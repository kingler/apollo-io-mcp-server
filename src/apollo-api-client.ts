interface ApolloSearchParams {
  job_titles?: string[];
  industries?: string[];
  company_sizes?: string[];
  locations?: string[];
  limit?: number;
}

interface ApolloResponse {
  people?: any[];
  pagination?: {
    page: number;
    per_page: number;
    total_entries: number;
  };
  error?: string;
  details?: string;
}

export class ApolloAPIClient {
  private readonly baseUrl = "https://api.apollo.io/v1";
  private readonly userAgent = "jetvision-apollo-mcp/1.0";
  private apiKey: string;
  private requestQueue: Promise<any>[] = [];
  private readonly maxConcurrentRequests = 10;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  async searchPeople(params: any): Promise<ApolloResponse> {
    // Don't validate here - let Apollo API handle validation
    // Just ensure we have some parameters
    if (!params || Object.keys(params).length === 0) {
      throw new Error("At least one search parameter is required");
    }

    // Check concurrent request limit
    if (this.requestQueue.length >= this.maxConcurrentRequests) {
      await Promise.race(this.requestQueue);
    }

    const requestPromise = this.makeRequest("/mixed_people/search", "POST", params);
    this.requestQueue.push(requestPromise);

    try {
      const result = await requestPromise;
      return result;
    } finally {
      const index = this.requestQueue.indexOf(requestPromise);
      if (index > -1) {
        this.requestQueue.splice(index, 1);
      }
    }
  }

  async enrichContact(email: string): Promise<any> {
    return this.makeRequest("/people/match", "POST", { email });
  }

  async createSequence(data: any): Promise<any> {
    return this.makeRequest("/emailer_campaigns", "POST", data);
  }

  async getAccountByDomain(domain: string): Promise<any> {
    return this.makeRequest("/accounts/search", "POST", { 
      domain,
      limit: 1 
    });
  }

  async getEngagementMetrics(sequenceId: string, startDate?: string, endDate?: string): Promise<any> {
    const params: any = { campaign_id: sequenceId };
    if (startDate) params.start_date = startDate;
    if (endDate) params.end_date = endDate;
    
    return this.makeRequest("/emailer_campaigns/stats", "GET", params);
  }

  async searchOrganizations(params: any): Promise<any> {
    return this.makeRequest("/organizations/search", "POST", params);
  }

  async bulkEnrichPeople(contacts: any[]): Promise<any> {
    return this.makeRequest("/people/bulk_match", "POST", { 
      people: contacts 
    });
  }

  async bulkEnrichOrganizations(organizations: any[]): Promise<any> {
    return this.makeRequest("/organizations/bulk_match", "POST", { 
      organizations 
    });
  }

  async createContact(contactData: any): Promise<any> {
    return this.makeRequest("/contacts", "POST", contactData);
  }

  async updateContact(contactId: string, updates: any): Promise<any> {
    return this.makeRequest(`/contacts/${contactId}`, "PUT", updates);
  }

  async searchContacts(params: any): Promise<any> {
    return this.makeRequest("/contacts/search", "POST", params);
  }

  async searchNews(params: any): Promise<any> {
    return this.makeRequest("/news/search", "POST", params);
  }

  async searchJobPostings(organizationId: string, params?: any): Promise<any> {
    return this.makeRequest(`/organizations/${organizationId}/job_postings`, "GET", params);
  }

  async createDeal(dealData: any): Promise<any> {
    return this.makeRequest("/deals", "POST", dealData);
  }

  async updateDeal(dealId: string, updates: any): Promise<any> {
    return this.makeRequest(`/deals/${dealId}`, "PUT", updates);
  }

  async searchDeals(params: any): Promise<any> {
    return this.makeRequest("/deals/search", "POST", params);
  }

  async createTask(taskData: any): Promise<any> {
    return this.makeRequest("/tasks", "POST", taskData);
  }

  async logCall(callData: any): Promise<any> {
    return this.makeRequest("/calls", "POST", callData);
  }

  async getApiUsage(params?: any): Promise<any> {
    return this.makeRequest("/usage_reports", "GET", params);
  }

  async getCreditBalance(): Promise<{ total_credits: number; used_credits: number; remaining_credits: number }> {
    try {
      // The /usage_reports endpoint requires a MASTER API key
      // https://docs.apollo.io/reference/view-api-usage-stats
      // Regular API keys will get a 403 response
      
      const currentDate = new Date();
      const startOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
      
      const params = {
        start_date: startOfMonth.toISOString().split('T')[0],
        end_date: currentDate.toISOString().split('T')[0]
      };
      
      const response = await this.makeRequest("/usage_reports", "GET", params);
      
      if (response && response.credit_usage) {
        // Response contains credit usage information
        const totalUsed = (response.credit_usage.email_credits || 0) + 
                         (response.credit_usage.phone_credits || 0) + 
                         (response.credit_usage.export_credits || 0);
        
        // Get plan limits from the response or use defaults
        const planLimit = response.credit_limit || 1000; // Basic plan typically has 1000 credits/month
        
        return {
          total_credits: planLimit,
          used_credits: totalUsed,
          remaining_credits: planLimit - totalUsed
        };
      }
      
      // If no usage data (likely due to non-master key), use local tracking
      const tracker = (await import('./credit-tracker.js')).CreditTracker.getInstance();
      return tracker.getBalance();
      
    } catch (error: any) {
      // Handle 403 (requires master key) or 404 (endpoint not available)
      if (error.message?.includes('403') || error.message?.includes('Authentication')) {
        console.warn('Credit balance requires master API key. Using local tracking.');
      }
      
      // Fall back to local credit tracking
      const tracker = (await import('./credit-tracker.js')).CreditTracker.getInstance();
      return tracker.getBalance();
    }
  }

  async makeRequest(endpoint: string, method: string, data?: any): Promise<any> {
    const url = `${this.baseUrl}${endpoint}`;
    const headers = {
      "X-Api-Key": this.apiKey,
      "Content-Type": "application/json",
      "User-Agent": this.userAgent
    };

    const options: RequestInit = {
      method,
      headers,
      body: method !== "GET" && data ? JSON.stringify(data) : undefined
    };

    // Add query params for GET requests
    let finalUrl = url;
    if (method === "GET" && data) {
      const params = new URLSearchParams(data);
      finalUrl = `${url}?${params}`;
    }

    try {
      const response = await fetch(finalUrl, options);

      // Handle rate limiting with exponential backoff
      if (response.status === 429) {
        const retryAfter = response.headers.get("Retry-After");
        const waitTime = retryAfter ? parseInt(retryAfter) * 1000 : 2000;
        
        await new Promise(resolve => setTimeout(resolve, waitTime));
        return this.makeRequest(endpoint, method, data);
      }

      if (response.status === 401) {
        throw new Error("Authentication failed: Invalid API key");
      }

      const responseData = await response.json() as any;

      if (!response.ok) {
        const errorMessage = responseData?.details || responseData?.error || `HTTP ${response.status}`;
        throw new Error(errorMessage);
      }

      // Validate response format
      if (endpoint.includes("/people/search") && !responseData?.people) {
        throw new Error("Invalid response format: missing 'people' field");
      }

      return responseData;
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error("Network error occurred");
    }
  }
}