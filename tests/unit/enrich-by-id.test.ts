/**
 * Unit tests for src/enrich-by-id.ts
 * Testing Apollo ID-based enrichment functionality
 */

import { describe, test, expect, beforeEach, jest } from '@jest/globals';
import { handleEnrichById, ApolloEnrichment } from '../../src/enrich-by-id';
import { ApolloAPIClient } from '../../src/apollo-api-client';

// Mock the API client
jest.mock('../../src/apollo-api-client');

describe('enrich-by-id', () => {
  let mockApiClient: jest.Mocked<ApolloAPIClient>;
  
  beforeEach(() => {
    jest.clearAllMocks();
    
    // Setup mock API client
    mockApiClient = {
      makeRequest: jest.fn(),
      searchPeople: jest.fn(),
      enrichContact: jest.fn(),
    } as any;
    
    (ApolloAPIClient as jest.MockedClass<typeof ApolloAPIClient>).mockImplementation(() => mockApiClient);
  });

  describe('ApolloEnrichment', () => {
    let enrichment: ApolloEnrichment;
    const testApiKey = 'test-api-key-123';

    beforeEach(() => {
      enrichment = new ApolloEnrichment(testApiKey);
    });

    describe('enrichByApolloId', () => {
      const mockApolloId = 'apollo_id_123';
      
      test('should successfully enrich contact with revealed email', async () => {
        // Arrange
        const mockResponse = {
          person: {
            id: mockApolloId,
            name: 'John Doe',
            email: 'john.doe@example.com',
            personal_emails: ['john.personal@gmail.com'],
            title: 'CEO',
            organization: { name: 'Example Corp' },
            organization_name: 'Example Corp',
            city: 'New York',
            state: 'NY',
            linkedin_url: 'https://linkedin.com/in/johndoe',
            email_status: 'verified'
          }
        };
        
        mockApiClient.makeRequest.mockResolvedValue(mockResponse);

        // Act
        const result = await enrichment.enrichByApolloId({
          apolloId: mockApolloId,
          revealEmails: true,
          revealPhones: false
        });

        // Assert
        expect(result.success).toBe(true);
        expect(result.data).toEqual({
          id: mockApolloId,
          name: 'John Doe',
          email: 'john.doe@example.com',
          personalEmails: ['john.personal@gmail.com'],
          phone: undefined,
          linkedinUrl: 'https://linkedin.com/in/johndoe',
          title: 'CEO',
          company: 'Example Corp',
          location: 'New York, NY',
          emailStatus: 'verified'
        });
        expect(result.creditsUsed).toBe(1);
        
        // Verify API call
        expect(mockApiClient.makeRequest).toHaveBeenCalledWith(
          '/people/match',
          'POST',
          {
            id: mockApolloId,
            reveal_personal_emails: true,
            reveal_phone_number: false
          }
        );
      });

      test('should handle locked email and use personal email instead', async () => {
        // Arrange
        const mockResponse = {
          person: {
            id: mockApolloId,
            name: 'Jane Smith',
            email: 'email_not_unlocked@domain.com',
            personal_emails: ['jane.smith@gmail.com'],
            title: 'CFO'
          }
        };
        
        mockApiClient.makeRequest.mockResolvedValue(mockResponse);

        // Act
        const result = await enrichment.enrichByApolloId({
          apolloId: mockApolloId,
          revealEmails: true
        });

        // Assert
        expect(result.success).toBe(true);
        expect(result.data?.email).toBe('jane.smith@gmail.com');
        expect(result.data?.personalEmails).toEqual(['jane.smith@gmail.com']);
      });

      test('should handle phone number revelation', async () => {
        // Arrange
        const mockResponse = {
          person: {
            id: mockApolloId,
            name: 'Bob Johnson',
            phone_numbers: [{ sanitized_number: '+1-555-0123' }]
          }
        };
        
        mockApiClient.makeRequest.mockResolvedValue(mockResponse);

        // Act
        const result = await enrichment.enrichByApolloId({
          apolloId: mockApolloId,
          revealEmails: false,
          revealPhones: true
        });

        // Assert
        expect(result.success).toBe(true);
        expect(result.data?.phone).toBe('+1-555-0123');
        expect(result.creditsUsed).toBe(1);
      });

      test('should handle person not found', async () => {
        // Arrange
        mockApiClient.makeRequest.mockResolvedValue({});

        // Act
        const result = await enrichment.enrichByApolloId({
          apolloId: 'invalid_id'
        });

        // Assert
        expect(result.success).toBe(false);
        expect(result.error).toBe('Person not found or enrichment failed');
      });

      test('should handle API errors gracefully', async () => {
        // Arrange
        const errorMessage = 'API rate limit exceeded';
        mockApiClient.makeRequest.mockRejectedValue(new Error(errorMessage));

        // Act
        const result = await enrichment.enrichByApolloId({
          apolloId: mockApolloId
        });

        // Assert
        expect(result.success).toBe(false);
        expect(result.error).toBe(errorMessage);
      });

      test('should not count credits for locked emails', async () => {
        // Arrange
        const mockResponse = {
          person: {
            id: mockApolloId,
            name: 'Test User',
            email: 'email_not_unlocked@domain.com'
          }
        };
        
        mockApiClient.makeRequest.mockResolvedValue(mockResponse);

        // Act
        const result = await enrichment.enrichByApolloId({
          apolloId: mockApolloId,
          revealEmails: true
        });

        // Assert
        expect(result.success).toBe(true);
        expect(result.creditsUsed).toBe(0);
      });
    });

    describe('bulkEnrichByIds', () => {
      test('should process multiple IDs in batches', async () => {
        // Arrange
        const apolloIds = Array.from({ length: 15 }, (_, i) => `id_${i}`);
        const mockResponse = (id: string) => ({
          person: {
            id,
            name: `Person ${id}`,
            email: `${id}@example.com`
          }
        });
        
        mockApiClient.makeRequest.mockImplementation((endpoint, method, params: any) => 
          Promise.resolve(mockResponse(params.id))
        );

        // Act
        const results = await enrichment.bulkEnrichByIds(apolloIds, true, false);

        // Assert
        expect(results).toHaveLength(15);
        expect(results[0].data?.id).toBe('id_0');
        expect(results[14].data?.id).toBe('id_14');
        
        // Should be called 15 times (once per ID)
        expect(mockApiClient.makeRequest).toHaveBeenCalledTimes(15);
      });

      test('should handle partial failures in bulk enrichment', async () => {
        // Arrange
        const apolloIds = ['id_1', 'id_2', 'id_3'];
        
        mockApiClient.makeRequest
          .mockResolvedValueOnce({ person: { id: 'id_1', name: 'Person 1' } })
          .mockRejectedValueOnce(new Error('Network error'))
          .mockResolvedValueOnce({ person: { id: 'id_3', name: 'Person 3' } });

        // Act
        const results = await enrichment.bulkEnrichByIds(apolloIds);

        // Assert
        expect(results).toHaveLength(3);
        expect(results[0].success).toBe(true);
        expect(results[1].success).toBe(false);
        expect(results[1].error).toBe('Network error');
        expect(results[2].success).toBe(true);
      });
    });

    describe('enrichByNameAndCompany', () => {
      test('should search and enrich by name and company', async () => {
        // Arrange
        const name = 'Satya Nadella';
        const company = 'Microsoft';
        const mockSearchResponse = {
          people: [{
            id: 'satya_id',
            name,
            organization: { name: company },
            email: 'satya@microsoft.com',
            personal_emails: [],
            linkedin_url: 'https://linkedin.com/in/satyanadella'
          }]
        };
        
        mockApiClient.searchPeople.mockResolvedValue(mockSearchResponse);
        mockApiClient.makeRequest.mockResolvedValue({
          person: mockSearchResponse.people[0]
        });

        // Act
        const result = await enrichment.enrichByNameAndCompany(name, company, true);

        // Assert
        expect(result.success).toBe(true);
        expect(result.data?.name).toBe(name);
        expect(result.data?.company).toBe(company);
        
        // Should search first
        expect(mockApiClient.searchPeople).toHaveBeenCalledWith({
          q_keywords: `${name} ${company}`,
          per_page: 1,
          reveal_personal_emails: true
        });
      });

      test('should handle person not found in search', async () => {
        // Arrange
        mockApiClient.searchPeople.mockResolvedValue({ people: [] });

        // Act
        const result = await enrichment.enrichByNameAndCompany('Unknown Person', 'Unknown Corp');

        // Assert
        expect(result.success).toBe(false);
        expect(result.error).toBe('Person not found');
      });

      test('should handle search API errors', async () => {
        // Arrange
        mockApiClient.searchPeople.mockRejectedValue(new Error('Search failed'));

        // Act
        const result = await enrichment.enrichByNameAndCompany('Test', 'Company');

        // Assert
        expect(result.success).toBe(false);
        expect(result.error).toBe('Search failed');
      });
    });
  });

  describe('handleEnrichById', () => {
    test('should format successful enrichment response', async () => {
      // Arrange
      const mockResponse = {
        person: {
          id: 'test_id',
          name: 'Test Person',
          title: 'CEO',
          organization: { name: 'Test Corp' },
          city: 'Boston',
          state: 'MA',
          email: 'test@example.com',
          personal_emails: ['personal@gmail.com'],
          linkedin_url: 'https://linkedin.com/in/test',
          email_status: 'verified'
        }
      };
      
      const mockApiClient = {
        makeRequest: jest.fn().mockResolvedValue(mockResponse)
      } as any;
      
      (ApolloAPIClient as jest.MockedClass<typeof ApolloAPIClient>).mockImplementation(() => mockApiClient);

      // Act
      const result = await handleEnrichById('test_id', 'api_key', { revealEmails: true });

      // Assert
      expect(result.content).toHaveLength(1);
      expect(result.content[0].type).toBe('text');
      expect(result.content[0].text).toContain('Test Person');
      expect(result.content[0].text).toContain('CEO');
      expect(result.content[0].text).toContain('Test Corp');
      expect(result.content[0].text).toContain('test@example.com');
    });

    test('should format error response', async () => {
      // Arrange
      const mockApiClient = {
        makeRequest: jest.fn().mockRejectedValue(new Error('API Error'))
      } as any;
      
      (ApolloAPIClient as jest.MockedClass<typeof ApolloAPIClient>).mockImplementation(() => mockApiClient);

      // Act
      const result = await handleEnrichById('invalid_id', 'api_key');

      // Assert
      expect(result.content).toHaveLength(1);
      expect(result.content[0].type).toBe('text');
      expect(result.content[0].text).toContain('Enrichment failed: API Error');
    });

    test('should respect reveal options', async () => {
      // Arrange
      const mockApiClient = {
        makeRequest: jest.fn().mockResolvedValue({ person: { id: 'test' } })
      } as any;
      
      (ApolloAPIClient as jest.MockedClass<typeof ApolloAPIClient>).mockImplementation(() => mockApiClient);

      // Act
      await handleEnrichById('test_id', 'api_key', { 
        revealEmails: false, 
        revealPhones: true 
      });

      // Assert
      expect(mockApiClient.makeRequest).toHaveBeenCalledWith(
        '/people/match',
        'POST',
        expect.objectContaining({
          id: 'test_id',
          reveal_personal_emails: false,
          reveal_phone_number: true
        })
      );
    });
  });
});