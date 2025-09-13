/**
 * Unit tests for src/apollo-api-client.ts
 * Testing Apollo API client functionality including credit balance tracking
 */

import { describe, test, expect, beforeEach, jest } from '@jest/globals';
import { ApolloAPIClient } from '../../src/apollo-api-client.js';
import fetch from 'node-fetch';

// Mock fetch
jest.mock('node-fetch');
const mockFetch = fetch as jest.MockedFunction<typeof fetch>;

describe('ApolloAPIClient', () => {
  let client: ApolloAPIClient;
  const testApiKey = 'test-api-key-123';

  beforeEach(() => {
    jest.clearAllMocks();
    client = new ApolloAPIClient(testApiKey);
  });

  describe('getCreditBalance', () => {
    test('should return credit balance from rate limits endpoint', async () => {
      // Arrange
      const mockResponse = {
        credit_limit: 500,
        credits_used: 150,
        rate_limit_status: 'ok'
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => mockResponse,
        headers: new Map()
      } as any);

      // Act
      const balance = await client.getCreditBalance();

      // Assert
      expect(balance).toEqual({
        total_credits: 500,
        used_credits: 150,
        remaining_credits: 350
      });

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.apollo.io/v1/rate_limits?',
        expect.objectContaining({
          method: 'GET',
          headers: expect.objectContaining({
            'X-Api-Key': testApiKey
          })
        })
      );
    });

    test('should handle missing credit_limit in response', async () => {
      // Arrange
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({}),
        headers: new Map()
      } as any);

      // Act
      const balance = await client.getCreditBalance();

      // Assert
      expect(balance).toEqual({
        total_credits: 100,
        used_credits: 0,
        remaining_credits: 100
      });
    });

    test('should handle API errors gracefully', async () => {
      // Arrange
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      // Act
      const balance = await client.getCreditBalance();

      // Assert
      expect(balance).toEqual({
        total_credits: 100,
        used_credits: 0,
        remaining_credits: 100
      });
    });

    test('should handle 401 unauthorized response', async () => {
      // Arrange
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ error: 'Unauthorized' }),
        headers: new Map()
      } as any);

      // Act
      const balance = await client.getCreditBalance();

      // Assert
      expect(balance).toEqual({
        total_credits: 100,
        used_credits: 0,
        remaining_credits: 100
      });
    });

    test('should calculate remaining credits correctly', async () => {
      // Arrange
      const mockResponse = {
        credit_limit: 1000,
        credits_used: 750
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => mockResponse,
        headers: new Map()
      } as any);

      // Act
      const balance = await client.getCreditBalance();

      // Assert
      expect(balance.remaining_credits).toBe(250);
      expect(balance.total_credits).toBe(1000);
      expect(balance.used_credits).toBe(750);
    });

    test('should handle zero credits', async () => {
      // Arrange
      const mockResponse = {
        credit_limit: 100,
        credits_used: 100
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => mockResponse,
        headers: new Map()
      } as any);

      // Act
      const balance = await client.getCreditBalance();

      // Assert
      expect(balance.remaining_credits).toBe(0);
    });
  });

  describe('searchPeople', () => {
    test('should pass correct parameters to API', async () => {
      // Arrange
      const searchParams = {
        q_person_titles: ['CEO'],
        q_organization_industries: ['technology'],
        reveal_personal_emails: true,
        per_page: 10
      };

      const mockResponse = {
        people: [
          { id: '1', name: 'John Doe', email: 'john@example.com' }
        ],
        pagination: { total_entries: 1 }
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => mockResponse,
        headers: new Map()
      } as any);

      // Act
      const result = await client.searchPeople(searchParams);

      // Assert
      expect(result).toEqual(mockResponse);
      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.apollo.io/v1/mixed_people/search',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify(searchParams)
        })
      );
    });

    test('should handle rate limiting with retry', async () => {
      // Arrange
      const searchParams = { q_person_titles: ['CEO'] };

      // First call returns 429, second succeeds
      mockFetch
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          headers: new Map([['Retry-After', '2']]),
          json: async () => ({ error: 'Rate limited' })
        } as any)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ people: [] }),
          headers: new Map()
        } as any);

      // Act
      const result = await client.searchPeople(searchParams);

      // Assert
      expect(result).toEqual({ people: [] });
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    test('should validate required search parameters', async () => {
      // Act & Assert
      await expect(client.searchPeople({})).rejects.toThrow(
        'At least one search parameter is required'
      );
    });
  });

  describe('enrichContact', () => {
    test('should enrich contact by email', async () => {
      // Arrange
      const email = 'test@example.com';
      const mockResponse = {
        person: {
          email,
          name: 'Test Person',
          title: 'CEO',
          organization_name: 'Test Corp'
        }
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => mockResponse,
        headers: new Map()
      } as any);

      // Act
      const result = await client.enrichContact(email);

      // Assert
      expect(result).toEqual(mockResponse);
      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.apollo.io/v1/people/match',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ email })
        })
      );
    });
  });

  describe('makeRequest', () => {
    test('should handle authentication errors', async () => {
      // Arrange
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ error: 'Invalid API key' }),
        headers: new Map()
      } as any);

      // Act & Assert
      await expect(client.searchPeople({ q_person_titles: ['CEO'] }))
        .rejects.toThrow('Authentication failed: Invalid API key');
    });

    test('should handle network errors', async () => {
      // Arrange
      mockFetch.mockRejectedValueOnce(new Error('Network failure'));

      // Act & Assert
      await expect(client.searchPeople({ q_person_titles: ['CEO'] }))
        .rejects.toThrow('Network error occurred');
    });
  });
});