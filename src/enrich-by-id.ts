/**
 * Apollo ID-based Enrichment Functions
 * 
 * These functions allow enriching contact information using Apollo IDs
 * obtained from the search results, which can reveal emails and LinkedIn URLs
 */

import { ApolloAPIClient } from './apollo-api-client';

export interface EnrichByIdParams {
  apolloId: string;
  revealEmails?: boolean;
  revealPhones?: boolean;
  revealLinkedIn?: boolean;
}

export interface EnrichmentResult {
  success: boolean;
  data?: {
    id: string;
    name: string;
    email?: string;
    personalEmails?: string[];
    phone?: string;
    linkedinUrl?: string;
    title?: string;
    company?: string;
    location?: string;
    emailStatus?: string;
  };
  error?: string;
  creditsUsed?: number;
}

export class ApolloEnrichment {
  private apiClient: ApolloAPIClient;

  constructor(apiKey: string) {
    this.apiClient = new ApolloAPIClient(apiKey);
  }

  /**
   * Enrich a contact by their Apollo ID
   * This is the proper way to reveal emails after a search
   */
  async enrichByApolloId(params: EnrichByIdParams): Promise<EnrichmentResult> {
    const { apolloId, revealEmails = true, revealPhones = false, revealLinkedIn = true } = params;

    try {
      // Apollo's people/match endpoint can work with ID
      const response = await (this.apiClient as any).makeRequest('/people/match', 'POST', {
        id: apolloId,
        reveal_personal_emails: revealEmails,
        reveal_phone_number: revealPhones,
        // Note: LinkedIn is usually included without credits
      });

      if (response.person) {
        const person = response.person;
        
        // Extract emails - check both work email and personal emails
        let email = person.email;
        let personalEmails = person.personal_emails || [];
        
        // If work email is locked but we have personal emails, use those
        if (email?.includes('unlock') && personalEmails.length > 0) {
          email = personalEmails[0];
        }

        // Count credits used
        let creditsUsed = 0;
        if (revealEmails && (email && !email.includes('unlock'))) creditsUsed++;
        if (revealPhones && person.phone_numbers?.length > 0) creditsUsed++;

        return {
          success: true,
          data: {
            id: apolloId,
            name: person.name || 'Unknown',
            email: email,
            personalEmails: personalEmails,
            phone: person.phone_numbers?.[0]?.sanitized_number,
            linkedinUrl: person.linkedin_url,
            title: person.title,
            company: person.organization?.name || person.organization_name,
            location: `${person.city || ''}, ${person.state || ''}`.trim(),
            emailStatus: person.email_status
          },
          creditsUsed
        };
      } else {
        return {
          success: false,
          error: 'Person not found or enrichment failed'
        };
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Enrichment failed'
      };
    }
  }

  /**
   * Bulk enrich multiple contacts by their Apollo IDs
   * More efficient than individual enrichments
   */
  async bulkEnrichByIds(
    apolloIds: string[], 
    revealEmails = true, 
    revealPhones = false
  ): Promise<EnrichmentResult[]> {
    const results: EnrichmentResult[] = [];
    
    // Process in batches of 10 (Apollo's typical bulk limit)
    const batchSize = 10;
    for (let i = 0; i < apolloIds.length; i += batchSize) {
      const batch = apolloIds.slice(i, i + batchSize);
      
      // Process batch in parallel
      const batchPromises = batch.map(id => 
        this.enrichByApolloId({ 
          apolloId: id, 
          revealEmails, 
          revealPhones 
        })
      );
      
      const batchResults = await Promise.all(batchPromises);
      results.push(...batchResults);
      
      // Add delay to respect rate limits
      if (i + batchSize < apolloIds.length) {
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
    
    return results;
  }

  /**
   * Alternative: Enrich using the person's name and company
   * Useful when you don't have the Apollo ID
   */
  async enrichByNameAndCompany(
    name: string, 
    company: string,
    revealEmails = true
  ): Promise<EnrichmentResult> {
    try {
      // First search for the person
      const searchResponse = await this.apiClient.searchPeople({
        q_keywords: `${name} ${company}`,
        per_page: 1,
        reveal_personal_emails: revealEmails
      });

      if (searchResponse.people && searchResponse.people.length > 0) {
        const person = searchResponse.people[0];
        
        // If we got an ID, we can do a proper enrichment
        if (person.id) {
          return this.enrichByApolloId({
            apolloId: person.id,
            revealEmails
          });
        }

        // Otherwise return what we have from search
        return {
          success: true,
          data: {
            id: person.id,
            name: person.name,
            email: person.email,
            personalEmails: person.personal_emails,
            linkedinUrl: person.linkedin_url,
            title: person.title,
            company: person.organization?.name,
            location: `${person.city || ''}, ${person.state || ''}`.trim()
          }
        };
      }

      return {
        success: false,
        error: 'Person not found'
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Search failed'
      };
    }
  }
}

/**
 * MCP Tool Handler for ID-based enrichment
 */
export async function handleEnrichById(
  apolloId: string,
  apiKey: string,
  options?: { revealEmails?: boolean; revealPhones?: boolean }
) {
  const enrichment = new ApolloEnrichment(apiKey);
  const result = await enrichment.enrichByApolloId({
    apolloId,
    revealEmails: options?.revealEmails ?? true,
    revealPhones: options?.revealPhones ?? false
  });

  if (result.success && result.data) {
    return {
      content: [
        {
          type: "text",
          text: `Enriched Contact:
Name: ${result.data.name}
Title: ${result.data.title || 'N/A'}
Company: ${result.data.company || 'N/A'}
Location: ${result.data.location || 'N/A'}
Email: ${result.data.email || 'Not revealed'}
Personal Emails: ${result.data.personalEmails?.join(', ') || 'None'}
LinkedIn: ${result.data.linkedinUrl || 'N/A'}
Phone: ${result.data.phone || 'Not revealed'}
Email Status: ${result.data.emailStatus || 'Unknown'}
Credits Used: ${result.creditsUsed || 0}`
        }
      ]
    };
  } else {
    return {
      content: [
        {
          type: "text",
          text: `Enrichment failed: ${result.error || 'Unknown error'}`
        }
      ]
    };
  }
}