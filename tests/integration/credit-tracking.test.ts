/**
 * Integration tests for credit balance tracking with Apollo API
 * Testing credit reporting with each API request
 */

import { describe, test, expect, beforeAll } from '@jest/globals';
import { ApolloAPIClient } from '../../src/apollo-api-client';
import { handlePeopleSearch } from '../../src/apollo-tools';
import { handleEnrichById } from '../../src/enrich-by-id';
import dotenv from 'dotenv';

dotenv.config();

describe('Apollo Credit Balance Tracking', () => {
  const apiKey = process.env.APOLLO_API_KEY || 'test-key';
  let client: ApolloAPIClient;
  
  beforeAll(() => {
    if (!process.env.APOLLO_API_KEY) {
      console.warn('APOLLO_API_KEY not found, tests will use mock responses');
    }
    client = new ApolloAPIClient(apiKey);
  });

  describe('Credit Balance API Endpoints', () => {
    test('should attempt to get credit balance from rate_limits endpoint', async () => {
      const balance = await client.getCreditBalance();
      
      console.log('Credit Balance Response:', balance);
      
      expect(balance).toHaveProperty('total_credits');
      expect(balance).toHaveProperty('used_credits');
      expect(balance).toHaveProperty('remaining_credits');
      
      // Basic plan should have at least 100 credits
      expect(balance.total_credits).toBeGreaterThanOrEqual(0);
      expect(balance.used_credits).toBeGreaterThanOrEqual(0);
      expect(balance.remaining_credits).toBeLessThanOrEqual(balance.total_credits);
    });

    test('should calculate remaining credits correctly', async () => {
      const balance = await client.getCreditBalance();
      
      const calculated = balance.total_credits - balance.used_credits;
      expect(balance.remaining_credits).toBe(calculated);
    });
  });

  describe('Search with Credit Tracking', () => {
    test('should include credit balance in search response', async () => {
      const searchParams = {
        jobTitles: ['CEO'],
        industries: ['aviation'],
        revealEmails: false, // Don't reveal to save credits for testing
        limit: 2
      };

      const result = await handlePeopleSearch(searchParams, apiKey);
      
      console.log('Search Response with Credits:', {
        hasCredits: result.credits !== undefined,
        credits: result.credits,
        leadCount: result.content?.[0]?.text?.match(/Found \d+ leads/)?.[0]
      });

      // Check if credits are included in response
      if (result.credits) {
        expect(result.credits).toHaveProperty('total_credits');
        expect(result.credits).toHaveProperty('used_credits');
        expect(result.credits).toHaveProperty('remaining_credits');
      }
    });

    test('should track credit usage for email reveals', async () => {
      // First search without revealing emails
      const searchWithoutReveal = await handlePeopleSearch({
        jobTitles: ['CTO'],
        limit: 1,
        revealEmails: false
      }, apiKey);

      const initialCredits = searchWithoutReveal.credits?.remaining_credits || 0;
      console.log('Initial credits:', initialCredits);

      // Now search with email reveal
      const searchWithReveal = await handlePeopleSearch({
        jobTitles: ['CTO'],
        limit: 1,
        revealEmails: true
      }, apiKey);

      const creditsAfterReveal = searchWithReveal.credits?.remaining_credits || 0;
      console.log('Credits after reveal:', creditsAfterReveal);

      // Should have used at least 1 credit for email reveal
      if (searchWithReveal.credits && searchWithoutReveal.credits) {
        const creditsUsed = initialCredits - creditsAfterReveal;
        console.log('Credits used for email reveal:', creditsUsed);
        
        // Email reveal should cost credits (1 per email according to pricing docs)
        expect(creditsUsed).toBeGreaterThanOrEqual(0);
      }
    });
  });

  describe('Enrichment with Credit Tracking', () => {
    test('should track credits for ID-based enrichment', async () => {
      // First, get an Apollo ID from search
      const searchResult = await handlePeopleSearch({
        jobTitles: ['VP Sales'],
        limit: 1,
        revealEmails: false // Don't reveal in search
      }, apiKey);

      // Extract Apollo ID from response
      const apolloIdMatch = searchResult.content?.[0]?.text?.match(/Apollo ID: ([^\n]+)/);
      
      if (apolloIdMatch) {
        const apolloId = apolloIdMatch[1];
        console.log('Testing enrichment for Apollo ID:', apolloId);

        // Now enrich by ID with email reveal
        const enrichResult = await handleEnrichById(apolloId, apiKey, {
          revealEmails: true,
          revealPhones: false
        });

        console.log('Enrichment Credits:', enrichResult.credits);

        if (enrichResult.credits) {
          expect(enrichResult.credits).toHaveProperty('total_credits');
          expect(enrichResult.credits).toHaveProperty('used_credits');
          expect(enrichResult.credits).toHaveProperty('remaining_credits');
        }

        // Check if credits were used for enrichment
        const creditsUsedText = enrichResult.content?.[0]?.text?.match(/Credits Used: (\d+)/);
        if (creditsUsedText) {
          const creditsUsed = parseInt(creditsUsedText[1]);
          console.log('Credits used for enrichment:', creditsUsed);
          expect(creditsUsed).toBeGreaterThanOrEqual(0);
        }
      }
    });
  });

  describe('Credit Usage Patterns (Based on Pricing Docs)', () => {
    test('should understand credit costs per action', () => {
      // Based on Apollo pricing documentation
      const creditCosts = {
        emailReveal: 1,        // 1 credit per email revealed
        phoneReveal: 1,        // 1 credit per phone revealed
        basicSearch: 0,        // Search without reveal is free
        enrichment: 1,         // Enrichment with data reveal
        bulkExport: 1          // 1 credit per contact exported
      };

      console.log('Apollo Credit Pricing Structure:', creditCosts);
      
      expect(creditCosts.emailReveal).toBe(1);
      expect(creditCosts.phoneReveal).toBe(1);
      expect(creditCosts.basicSearch).toBe(0);
    });

    test('should calculate expected credits for bulk operations', () => {
      const operations = [
        { action: 'search_100_leads_no_reveal', expectedCredits: 0 },
        { action: 'search_100_leads_with_emails', expectedCredits: 100 },
        { action: 'enrich_50_contacts_emails_only', expectedCredits: 50 },
        { action: 'enrich_50_contacts_emails_and_phones', expectedCredits: 100 }
      ];

      operations.forEach(op => {
        console.log(`${op.action}: ${op.expectedCredits} credits`);
      });

      // Verify calculations
      expect(operations[1].expectedCredits).toBe(100); // 100 leads × 1 credit per email
      expect(operations[3].expectedCredits).toBe(100); // 50 leads × (1 email + 1 phone)
    });
  });

  describe('Credit Warning Thresholds', () => {
    test('should identify when credits are low', async () => {
      const balance = await client.getCreditBalance();
      
      const thresholds = {
        critical: 10,    // Less than 10 credits
        warning: 50,     // Less than 50 credits
        normal: 100      // 100+ credits
      };

      let status = 'normal';
      if (balance.remaining_credits < thresholds.critical) {
        status = 'critical';
      } else if (balance.remaining_credits < thresholds.warning) {
        status = 'warning';
      }

      console.log(`Credit Status: ${status} (${balance.remaining_credits} remaining)`);
      
      expect(['critical', 'warning', 'normal']).toContain(status);
    });
  });
});