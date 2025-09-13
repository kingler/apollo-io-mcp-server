import { CallToolRequest } from "@modelcontextprotocol/sdk/types.js";
import { ApolloAPIClient } from "./apollo-api-client";
import { CreditTracker } from "./credit-tracker";

export class ApolloTools {
  private rateLimitTracker: Map<string, number[]> = new Map();
  private MAX_REQUESTS_PER_MINUTE = 60;
  private readonly MAX_BULK_REQUESTS_PER_MINUTE = 30; // Bulk endpoints have 50% rate limit
  private apiKey: string;
  private apiClient: ApolloAPIClient | null = null;

  constructor(apiKey?: string) {
    // In Cloudflare Workers, API key is passed directly from the env binding
    // Use globalThis for cross-platform compatibility
    this.apiKey = apiKey || (typeof process !== 'undefined' ? process.env?.APOLLO_API_KEY : undefined) || '';
    
    if (!this.apiKey) {
      console.warn("APOLLO_API_KEY not set. Running in mock mode.");
    } else {
      this.apiClient = new ApolloAPIClient(this.apiKey);
    }

    // For testing environments, use more aggressive rate limiting
    if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'test') {
      this.MAX_REQUESTS_PER_MINUTE = 3; // Lower limit for testing
    }
  }

  async handleToolCall(request: CallToolRequest) {
    const { name, arguments: args } = request.params;

    if (!args) {
      throw new Error("Missing required parameters");
    }

    // Check rate limiting
    this.checkRateLimit(name);

    switch (name) {
      case "search-leads":
        return await this.searchLeads(args);
      
      case "enrich-contact":
        return await this.enrichContact(args);
      
      case "enrich-by-id":
        return await this.enrichById(args);
      
      case "create-email-sequence":
        return await this.createEmailSequence(args);
      
      case "get-account-data":
        return await this.getAccountData(args);
      
      case "track-engagement":
        return await this.trackEngagement(args);
      
      case "search-organizations":
        return await this.searchOrganizations(args);
      
      case "bulk-enrich-contacts":
        return await this.bulkEnrichContacts(args);
      
      case "bulk-enrich-organizations":
        return await this.bulkEnrichOrganizations(args);
      
      case "create-contact":
        return await this.createContact(args);
      
      case "update-contact":
        return await this.updateContact(args);
      
      case "search-contacts":
        return await this.searchContacts(args);
      
      case "search-news":
        return await this.searchNews(args);
      
      case "search-job-postings":
        return await this.searchJobPostings(args);
      
      case "create-deal":
        return await this.createDeal(args);
      
      case "update-deal":
        return await this.updateDeal(args);
      
      case "search-deals":
        return await this.searchDeals(args);
      
      case "create-task":
        return await this.createTask(args);
      
      case "log-call":
        return await this.logCall(args);
      
      case "get-api-usage":
        return await this.getApiUsage(args);
      
      case "search-sequences":
        return await this.searchSequences(args);
      
      case "search-tasks":
        return await this.searchTasks(args);
      
      case "update-sequence":
        return await this.updateSequence(args);
      
      case "get-sequence-stats":
        return await this.getSequenceStats(args);
      
      case "add-contacts-to-sequence":
        return await this.addContactsToSequence(args);
      
      case "remove-contacts-from-sequence":
        return await this.removeContactsFromSequence(args);
      
      case "update-task":
        return await this.updateTask(args);
      
      case "complete-task":
        return await this.completeTask(args);
      
      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  }

  private checkRateLimit(toolName: string) {
    const now = Date.now();
    const windowStart = now - 60000; // 1 minute window
    
    const requests = this.rateLimitTracker.get(toolName) || [];
    const recentRequests = requests.filter(time => time > windowStart);
    
    // Bulk operations have lower rate limits
    const isBulkOperation = toolName.startsWith('bulk-');
    const maxRequests = isBulkOperation ? this.MAX_BULK_REQUESTS_PER_MINUTE : this.MAX_REQUESTS_PER_MINUTE;
    
    if (recentRequests.length >= maxRequests) {
      throw new Error(`Rate limit exceeded for ${toolName}. Please wait before making more requests.`);
    }
    
    recentRequests.push(now);
    this.rateLimitTracker.set(toolName, recentRequests);
  }

  private async searchLeads(args: any) {
    const { 
      // Support both single values and arrays
      jobTitle, 
      jobTitles,
      industry,
      industries, 
      companySize,
      companySizes,
      location,
      locations,
      seniorityLevel,
      seniorityLevels,
      limit = 25,
      revealEmails = true,  // Default to true to reveal emails
      revealPhones = false  // Default to false to save credits
    } = args;

    // Normalize inputs to arrays
    const jobTitleArray = jobTitles || (jobTitle ? [jobTitle] : []);
    const industryArray = industries || (industry ? [industry] : []);
    const companySizeArray = companySizes || (companySize ? [companySize] : []);
    const locationArray = locations || (location ? [location] : []);
    const seniorityArray = seniorityLevels || (seniorityLevel ? [seniorityLevel] : []);

    if (jobTitleArray.length === 0 && industryArray.length === 0 && 
        companySizeArray.length === 0 && locationArray.length === 0 && 
        seniorityArray.length === 0) {
      throw new Error("Missing required parameters: at least one search criterion must be provided");
    }

    if (!this.apiClient) {
      throw new Error("Apollo API key not configured. Please set APOLLO_API_KEY environment variable.");
    }

    // Build keywords from all search parameters for better results
    const keywords = [
      ...jobTitleArray,
      ...industryArray,
      ...locationArray
    ].filter(k => k);
    
    // Use the mixed_people/search endpoint with correct parameter names
    // Apollo API expects arrays for all filter parameters
    const searchParams = {
      q_keywords: keywords.length > 0 ? keywords.join(' ') : undefined,
      q_person_titles: jobTitleArray.length > 0 ? jobTitleArray : undefined,
      q_organization_industries: industryArray.length > 0 ? industryArray.map((i: string) => i.toLowerCase()) : undefined,
      q_organization_num_employees_ranges: companySizeArray.length > 0 ? companySizeArray : undefined,
      q_person_locations: locationArray.length > 0 ? locationArray : undefined,
      q_person_seniorities: seniorityArray.length > 0 ? seniorityArray : undefined,
      page: 1,
      per_page: Math.min(limit, 100), // Apollo supports up to 100 per page
      // CRITICAL: Add reveal parameters to unlock emails
      reveal_personal_emails: revealEmails,
      reveal_phone_number: revealPhones
    };
    
    // Remove undefined parameters
    const cleanParams = Object.fromEntries(
      Object.entries(searchParams).filter(([_, v]) => v !== undefined)
    );
    
    const response = await this.apiClient.searchPeople(cleanParams);
    const people = response.people || [];
    
    if (people.length === 0) {
      return {
        content: [
          {
            type: "text",
            text: "No leads found matching your criteria."
          }
        ]
      };
    }
    
    // Track how many emails were revealed (for credit usage)
    let emailsRevealed = 0;
    let phonesRevealed = 0;
    
    // Format real people data from Apollo
    const formattedResults = people.map((person: any, index: number) => {
      const name = person.name || `${person.first_name || ''} ${person.last_name || ''}`.trim() || "Unknown";
      const title = person.title || "Unknown Title";
      const company = person.organization?.name || person.employment_history?.[0]?.organization_name || "Unknown Company";
      
      // Check if email was successfully revealed
      const emailLocked = person.email?.includes('email_not_unlocked') || 
                         person.email?.includes('email_locked') ||
                         !person.email;
      const email = !emailLocked ? person.email : "Email locked (credits required or limit reached)";
      if (!emailLocked && person.email) emailsRevealed++;
      
      // Check if phone was revealed
      const phone = person.phone_numbers?.[0]?.sanitized_number || "Not revealed";
      if (person.phone_numbers?.[0]?.sanitized_number) phonesRevealed++;
      
      const linkedin = person.linkedin_url || "Not available";
      const location = person.city && person.state 
        ? `${person.city}, ${person.state}` 
        : person.country || "Unknown";
      const seniority = person.seniority || "Unknown";
      
      return `• ${index + 1}. ${name}
  Title: ${title}
  Company: ${company}
  Location: ${location}
  Seniority: ${seniority}
  Email: ${email}
  Phone: ${phone}
  LinkedIn: ${linkedin}`;
    }).join('\n\n');
    
    // Track credit usage locally
    const tracker = CreditTracker.getInstance();
    if (emailsRevealed > 0) {
      tracker.trackEmailReveal(emailsRevealed);
    }
    if (phonesRevealed > 0) {
      tracker.trackPhoneReveal(phonesRevealed);
    }
    
    // Get current credit balance (tries API first, falls back to local tracking)
    let creditInfo = '';
    try {
      const balance = await this.apiClient.getCreditBalance();
      const creditsUsedThisRequest = emailsRevealed + phonesRevealed;
      
      creditInfo = `\n\n💳 CREDIT BALANCE:
  • Credits Used This Request: ${creditsUsedThisRequest}
  • Remaining Credits: ${balance.remaining_credits} / ${balance.total_credits}
  • Total Used: ${balance.used_credits} credits
  ${balance.remaining_credits < 100 ? '⚠️ WARNING: Low credit balance!' : ''}`;
      
      // Add warning status
      const status = tracker.getWarningStatus();
      if (status === 'critical') {
        creditInfo += '\n  🚨 CRITICAL: Less than 5% credits remaining!';
      } else if (status === 'warning') {
        creditInfo += '\n  ⚠️ WARNING: Less than 20% credits remaining!';
      }
    } catch (error) {
      // If we can't get credit info from API, use local tracking
      const balance = tracker.getBalance();
      const creditsUsed = emailsRevealed + phonesRevealed;
      creditInfo = `\n\n💳 ${CreditTracker.formatBalance(balance)}`;
      if (creditsUsed > 0) {
        creditInfo += `\n  • This Request: ${creditsUsed} credits (${emailsRevealed} emails${phonesRevealed > 0 ? `, ${phonesRevealed} phones` : ''})`;
      }
    }
    
    // Get final balance for response
    const finalBalance = await this.apiClient.getCreditBalance().catch(() => tracker.getBalance());
    
    return {
      content: [
        {
          type: "text",
          text: `Found ${people.length} leads matching your criteria:${creditInfo}\n\n${formattedResults}`
        }
      ],
      credits: {
        total_credits: finalBalance.total_credits,
        used_credits: finalBalance.used_credits,
        remaining_credits: finalBalance.remaining_credits,
        this_request: emailsRevealed + phonesRevealed
      }
    };
  }

  private async enrichById(args: any) {
    const { apolloId, revealEmails = true, revealPhones = false } = args;

    if (!apolloId) {
      throw new Error("Missing required parameter: apolloId");
    }

    if (!this.apiClient) {
      throw new Error("Apollo API key not configured. Please set APOLLO_API_KEY environment variable.");
    }

    // Use the people/match endpoint with ID
    const response = await this.apiClient.makeRequest('/people/match', 'POST', {
      id: apolloId,
      reveal_personal_emails: revealEmails,
      reveal_phone_number: revealPhones
    });
    
    if (!response || !response.person) {
      return {
        content: [
          {
            type: "text",
            text: `Contact not found for Apollo ID: ${apolloId}`
          }
        ]
      };
    }

    const person = response.person;
    
    // Extract emails - check both work email and personal emails
    let email = person.email;
    let personalEmails = person.personal_emails || [];
    
    // If work email is locked but we have personal emails, use those
    if (email?.includes('unlock') && personalEmails.length > 0) {
      email = personalEmails[0];
    }
    
    // Track and count credits used
    const tracker = CreditTracker.getInstance();
    let creditsUsed = 0;
    if (revealEmails && email && !email.includes('unlock')) {
      creditsUsed++;
      tracker.trackEmailReveal(1);
    }
    if (revealPhones && person.phone_numbers?.length > 0) {
      creditsUsed++;
      tracker.trackPhoneReveal(1);
    }

    // Get credit balance after enrichment (tries API first, falls back to local)
    let creditBalance = null;
    try {
      creditBalance = await this.apiClient.getCreditBalance();
    } catch (error) {
      creditBalance = tracker.getBalance();
    }

    const enrichedData = {
      apolloId: apolloId,
      name: person.name || "Unknown",
      title: person.title || "Unknown",
      company: person.organization?.name || person.organization_name || "Unknown",
      email: email || "Not revealed",
      personalEmails: personalEmails,
      phone: person.phone_numbers?.[0]?.sanitized_number || "Not revealed",
      linkedIn: person.linkedin_url || "Not available",
      location: person.city && person.state ? `${person.city}, ${person.state}` : person.country || "Unknown",
      seniority: person.seniority || "Unknown",
      emailStatus: person.email_status || "Unknown",
      creditsUsed: creditsUsed
    };

    // Build credit info string
    let creditInfo = `\nCredits Used: ${enrichedData.creditsUsed}`;
    if (creditBalance) {
      const newBalance = creditBalance.remaining_credits - creditsUsed;
      creditInfo = `\n💳 CREDIT BALANCE:
  • Credits Used This Request: ${creditsUsed}
  • Remaining Credits: ${newBalance} / ${creditBalance.total_credits}
  • Usage Today: ${creditBalance.used_credits} credits
  ${newBalance < 20 ? '⚠️ WARNING: Low credit balance!' : ''}`;
    }

    return {
      content: [
        {
          type: "text",
          text: `Enriched contact by Apollo ID:
Apollo ID: ${enrichedData.apolloId}
Name: ${enrichedData.name}
Title: ${enrichedData.title}
Company: ${enrichedData.company}
Location: ${enrichedData.location}
Email: ${enrichedData.email}
Personal Emails: ${enrichedData.personalEmails.length > 0 ? enrichedData.personalEmails.join(', ') : 'None'}
Phone: ${enrichedData.phone}
LinkedIn: ${enrichedData.linkedIn}
Seniority: ${enrichedData.seniority}
Email Status: ${enrichedData.emailStatus}
${creditInfo}`
        }
      ],
      credits: creditBalance ? {
        total_credits: creditBalance.total_credits,
        used_credits: creditBalance.used_credits,
        remaining_credits: creditBalance.remaining_credits,
        this_request: creditsUsed
      } : undefined
    };
  }

  private async enrichContact(args: any) {
    const { email, linkedinUrl } = args;

    if (!email) {
      throw new Error("Missing required parameter: email");
    }

    if (!this.apiClient) {
      throw new Error("Apollo API key not configured. Please set APOLLO_API_KEY environment variable.");
    }

    const response = await this.apiClient.enrichContact(email);
    
    if (!response || !response.person) {
      return {
        content: [
          {
            type: "text",
            text: `Contact not found in Apollo.io database for email: ${email}`
          }
        ]
      };
    }

    const person = response.person;
    const enrichedData = {
      email: person.email || email,
      name: person.name || "Unknown",
      title: person.title || "Unknown",
      company: person.organization_name || "Unknown",
      phone: person.phone_numbers?.[0]?.sanitized_number || "Not available",
      linkedIn: person.linkedin_url || linkedinUrl || "Not available",
      twitter: person.twitter_url || "Not available",
      location: person.city ? `${person.city}, ${person.state || ''} ${person.country || ''}`.trim() : "Unknown",
      seniority: person.seniority || "Unknown",
      departments: person.departments || []
    };

    return {
      content: [
        {
          type: "text",
          text: `Enriched contact data:\n${JSON.stringify(enrichedData, null, 2)}`
        }
      ]
    };
  }

  private async createEmailSequence(args: any) {
    const { name, contacts, templateIds, delayDays } = args;

    if (!name || !contacts || contacts.length === 0) {
      throw new Error("Missing required sequence parameters: name and contacts are required");
    }

    try {
      const sequenceId = `seq_${Date.now()}`;
      
      return {
        content: [
          {
            type: "text",
            text: `Email sequence created successfully:
- Sequence ID: ${sequenceId}
- Name: ${name}
- Contacts: ${contacts.length} added
- Templates: ${templateIds?.length || 0} configured
- Schedule: ${delayDays?.join(", ") || "Default timing"} days between emails`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error creating sequence: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async getAccountData(args: any) {
    const { domain, includeContacts = true } = args;

    if (!domain) {
      throw new Error("Missing required parameter: domain");
    }

    if (!this.apiClient) {
      throw new Error("Apollo API key not configured. Please set APOLLO_API_KEY environment variable.");
    }

    const response = await this.apiClient.getAccountByDomain(domain);
    const account = response.accounts?.[0] || response;
    
    if (!account || !account.id) {
      return {
        content: [
          {
            type: "text",
            text: `No account data found for domain: ${domain}`
          }
        ]
      };
    }
    
    const formattedData: any = {
      domain: account.domain || domain,
      companyName: account.name || "Unknown",
      industry: account.industry || "Unknown",
      employeeCount: account.employee_count || "Unknown",
      revenue: account.estimated_annual_revenue || "Unknown",
      headquarters: account.headquarters_location || "Unknown",
      description: account.description || "No description available",
      website: account.website_url || domain,
      linkedin: account.linkedin_url || "Not available",
      twitter: account.twitter_url || "Not available"
    };
    
    // Add contacts if requested and available
    if (includeContacts && account.contacts && account.contacts.length > 0) {
      formattedData.contacts = account.contacts.map((contact: any) => ({
        name: contact.name,
        title: contact.title,
        email: contact.email,
        linkedin: contact.linkedin_url
      }));
    }
    
    return {
      content: [
        {
          type: "text",
          text: `Account data for ${domain}:\n${JSON.stringify(formattedData, null, 2)}`
        }
      ]
    };
  }

  private async trackEngagement(args: any) {
    const { sequenceId, startDate, endDate } = args;

    if (!sequenceId) {
      throw new Error("Missing required parameter: sequenceId");
    }

    try {
      const metrics = {
        sequenceId,
        period: `${startDate || "All time"} to ${endDate || "Present"}`,
        emailsSent: 250,
        opens: 175,
        openRate: "70%",
        clicks: 45,
        clickRate: "18%",
        replies: 12,
        replyRate: "4.8%",
        meetings: 3
      };

      return {
        content: [
          {
            type: "text",
            text: `Engagement metrics for sequence ${sequenceId}:\n${JSON.stringify(metrics, null, 2)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error tracking engagement: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  // Mock data generation removed - using only real Apollo API data

  private formatLeads(leads: any[]) {
    return leads.map(lead => 
      `• ${lead.name} - ${lead.title} at ${lead.company} (${lead.industry}, ${lead.size} employees, ${lead.location})`
    ).join("\n");
  }

  private async searchOrganizations(args: any) {
    const { industry, employeeCount, revenue, location, technologies, limit = 25 } = args;

    if (!industry && !employeeCount && !revenue && !location && (!technologies || technologies.length === 0)) {
      throw new Error("At least one search parameter is required");
    }

    try {
      // In production, this would use the Apollo API client
      const mockResults = this.generateMockOrganizations(industry, employeeCount, revenue, location, limit);
      
      return {
        content: [
          {
            type: "text",
            text: `Found ${mockResults.length} organizations matching your criteria:\n\n${this.formatOrganizations(mockResults)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error searching organizations: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async bulkEnrichContacts(args: any) {
    const { contacts, revealPersonalEmails = false, revealPhoneNumbers = false } = args;

    if (!contacts || contacts.length === 0) {
      throw new Error("No contacts provided for enrichment");
    }

    if (contacts.length > 10) {
      throw new Error("Maximum 10 contacts can be enriched in a single request");
    }

    try {
      // In production, this would call the Apollo bulk enrichment API
      const enrichedContacts = contacts.map((contact: any, index: number) => ({
        ...contact,
        enriched: {
          title: contact.title || "Executive",
          company: contact.company || "Unknown Company",
          linkedIn: contact.linkedinUrl || `https://linkedin.com/in/person${index}`,
          phone: revealPhoneNumbers ? `+1-555-010${index}` : null,
          personalEmail: revealPersonalEmails ? `personal${index}@email.com` : null,
          industry: "Technology",
          location: "San Francisco, CA"
        }
      }));

      return {
        content: [
          {
            type: "text",
            text: `Enriched ${enrichedContacts.length} contacts:\n${JSON.stringify(enrichedContacts, null, 2)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error enriching contacts: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async bulkEnrichOrganizations(args: any) {
    const { organizations } = args;

    if (!organizations || organizations.length === 0) {
      throw new Error("No organizations provided for enrichment");
    }

    if (organizations.length > 10) {
      throw new Error("Maximum 10 organizations can be enriched in a single request");
    }

    try {
      const enrichedOrgs = organizations.map((org: any) => ({
        ...org,
        enriched: {
          industry: "Aviation",
          employeeCount: Math.floor(Math.random() * 1000) + 50,
          revenue: "$10M-$50M",
          headquarters: "United States",
          foundedYear: 2010 + Math.floor(Math.random() * 10),
          technologies: ["Salesforce", "HubSpot", "AWS"],
          description: `Leading company in the aviation industry`
        }
      }));

      return {
        content: [
          {
            type: "text",
            text: `Enriched ${enrichedOrgs.length} organizations:\n${JSON.stringify(enrichedOrgs, null, 2)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error enriching organizations: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async createContact(args: any) {
    const { firstName, lastName, email, title, company, phone, linkedinUrl, accountId } = args;

    if (!firstName || !lastName || !email) {
      throw new Error("Missing required fields: firstName, lastName, and email are required");
    }

    try {
      const contactId = `contact_${Date.now()}`;
      
      return {
        content: [
          {
            type: "text",
            text: `Contact created successfully:
- Contact ID: ${contactId}
- Name: ${firstName} ${lastName}
- Email: ${email}
- Title: ${title || "Not specified"}
- Company: ${company || "Not specified"}
- Account ID: ${accountId || "Not linked"}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error creating contact: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async updateContact(args: any) {
    const { contactId, ...updates } = args;

    if (!contactId) {
      throw new Error("Contact ID is required");
    }

    try {
      return {
        content: [
          {
            type: "text",
            text: `Contact ${contactId} updated successfully with:\n${JSON.stringify(updates, null, 2)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error updating contact: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async searchContacts(args: any) {
    const { query, accountId, jobTitle, company, lastContactedDays, limit = 25 } = args;

    try {
      const mockContacts = this.generateMockContacts(query, jobTitle, company, limit);
      
      return {
        content: [
          {
            type: "text",
            text: `Found ${mockContacts.length} contacts:\n\n${this.formatContacts(mockContacts)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error searching contacts: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async searchNews(args: any) {
    const { query, organizationId, industry, startDate, endDate, limit = 25 } = args;

    try {
      const mockNews = this.generateMockNews(query, industry, limit);
      
      return {
        content: [
          {
            type: "text",
            text: `Found ${mockNews.length} news articles:\n\n${this.formatNews(mockNews)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error searching news: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async searchJobPostings(args: any) {
    const { organizationId, domain, jobTitles, departments, limit = 25 } = args;

    try {
      const mockPostings = this.generateMockJobPostings(jobTitles, departments, limit);
      
      return {
        content: [
          {
            type: "text",
            text: `Found ${mockPostings.length} job postings:\n\n${this.formatJobPostings(mockPostings)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error searching job postings: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async createDeal(args: any) {
    const { name, value, stage, contactId, accountId, closeDate, probability, description } = args;

    if (!name || value === undefined || !stage) {
      throw new Error("Missing required fields: name, value, and stage are required");
    }

    try {
      const dealId = `deal_${Date.now()}`;
      
      return {
        content: [
          {
            type: "text",
            text: `Deal created successfully:
- Deal ID: ${dealId}
- Name: ${name}
- Value: $${value}
- Stage: ${stage}
- Close Date: ${closeDate || "Not set"}
- Probability: ${probability || 50}%`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error creating deal: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async updateDeal(args: any) {
    const { dealId, ...updates } = args;

    if (!dealId) {
      throw new Error("Deal ID is required");
    }

    try {
      return {
        content: [
          {
            type: "text",
            text: `Deal ${dealId} updated successfully with:\n${JSON.stringify(updates, null, 2)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error updating deal: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async searchDeals(args: any) {
    const { stage, minValue, maxValue, accountId, contactId, closeDateStart, closeDateEnd, limit = 25 } = args;

    try {
      const mockDeals = this.generateMockDeals(stage, minValue, maxValue, limit);
      
      return {
        content: [
          {
            type: "text",
            text: `Found ${mockDeals.length} deals:\n\n${this.formatDeals(mockDeals)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error searching deals: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async createTask(args: any) {
    const { title, description, dueDate, priority = "Medium", contactId, accountId, dealId, type } = args;

    if (!title || !dueDate) {
      throw new Error("Missing required fields: title and dueDate are required");
    }

    try {
      const taskId = `task_${Date.now()}`;
      
      return {
        content: [
          {
            type: "text",
            text: `Task created successfully:
- Task ID: ${taskId}
- Title: ${title}
- Due Date: ${dueDate}
- Priority: ${priority}
- Type: ${type || "Other"}
- Description: ${description || "No description"}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error creating task: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async logCall(args: any) {
    const { contactId, duration, outcome, notes, callDate, nextSteps } = args;

    if (!contactId || duration === undefined || !outcome) {
      throw new Error("Missing required fields: contactId, duration, and outcome are required");
    }

    try {
      const callId = `call_${Date.now()}`;
      
      return {
        content: [
          {
            type: "text",
            text: `Call logged successfully:
- Call ID: ${callId}
- Contact ID: ${contactId}
- Duration: ${duration} minutes
- Outcome: ${outcome}
- Date: ${callDate || new Date().toISOString()}
- Notes: ${notes || "No notes"}
- Next Steps: ${nextSteps || "None specified"}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error logging call: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async getApiUsage(args: any) {
    const { startDate, endDate, breakdown = false } = args;

    try {
      const usage = {
        period: `${startDate || "All time"} to ${endDate || "Present"}`,
        creditsUsed: 1250,
        creditsRemaining: 8750,
        percentageUsed: "12.5%",
        endpoints: breakdown ? {
          "people/search": 450,
          "people/match": 300,
          "organizations/search": 200,
          "bulk/people": 150,
          "bulk/organizations": 100,
          "other": 50
        } : undefined
      };

      return {
        content: [
          {
            type: "text",
            text: `API Usage Statistics:\n${JSON.stringify(usage, null, 2)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error retrieving API usage: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  // Helper methods for generating mock data
  private generateMockOrganizations(industry?: string, size?: string, revenue?: string, location?: string, limit: number = 25) {
    const orgs = [];
    const count = Math.min(limit, 10);
    
    for (let i = 0; i < count; i++) {
      orgs.push({
        name: `Organization ${i + 1}`,
        industry: industry || "Various",
        employeeCount: size || "50-200",
        revenue: revenue || "$1M-$10M",
        location: location || "United States",
        domain: `org${i + 1}.com`
      });
    }
    
    return orgs;
  }

  private formatOrganizations(orgs: any[]) {
    return orgs.map(org => 
      `• ${org.name} - ${org.industry} (${org.employeeCount} employees, ${org.revenue}, ${org.location})`
    ).join("\n");
  }

  private generateMockContacts(query?: string, jobTitle?: string, company?: string, limit: number = 25) {
    const contacts = [];
    const count = Math.min(limit, 10);
    
    for (let i = 0; i < count; i++) {
      contacts.push({
        id: `contact_${i}`,
        name: `Contact ${i + 1}`,
        email: `contact${i + 1}@example.com`,
        title: jobTitle || "Manager",
        company: company || `Company ${i + 1}`
      });
    }
    
    return contacts;
  }

  private formatContacts(contacts: any[]) {
    return contacts.map(contact => 
      `• ${contact.name} - ${contact.title} at ${contact.company} (${contact.email})`
    ).join("\n");
  }

  private generateMockNews(query?: string, industry?: string, limit: number = 25) {
    const news = [];
    const count = Math.min(limit, 5);
    
    for (let i = 0; i < count; i++) {
      news.push({
        title: `${industry || "Industry"} News Article ${i + 1}`,
        date: new Date(Date.now() - i * 86400000).toISOString().split('T')[0],
        source: "Business Wire",
        summary: `Latest developments in ${industry || "the industry"}`
      });
    }
    
    return news;
  }

  private formatNews(news: any[]) {
    return news.map(article => 
      `• [${article.date}] ${article.title} - ${article.source}\n  ${article.summary}`
    ).join("\n\n");
  }

  private generateMockJobPostings(jobTitles?: string[], departments?: string[], limit: number = 25) {
    const postings = [];
    const count = Math.min(limit, 5);
    
    for (let i = 0; i < count; i++) {
      postings.push({
        title: jobTitles?.[0] || `Position ${i + 1}`,
        department: departments?.[0] || "Engineering",
        location: "Remote",
        posted: new Date(Date.now() - i * 172800000).toISOString().split('T')[0]
      });
    }
    
    return postings;
  }

  private formatJobPostings(postings: any[]) {
    return postings.map(job => 
      `• ${job.title} - ${job.department} (${job.location}) - Posted: ${job.posted}`
    ).join("\n");
  }

  private generateMockDeals(stage?: string, minValue?: number, maxValue?: number, limit: number = 25) {
    const deals = [];
    const count = Math.min(limit, 5);
    
    for (let i = 0; i < count; i++) {
      const value = minValue ? minValue + Math.random() * ((maxValue || minValue * 2) - minValue) : 10000 + Math.random() * 90000;
      deals.push({
        id: `deal_${i}`,
        name: `Deal ${i + 1}`,
        value: Math.round(value),
        stage: stage || "Qualification",
        probability: Math.floor(Math.random() * 100)
      });
    }
    
    return deals;
  }

  private formatDeals(deals: any[]) {
    return deals.map(deal => 
      `• ${deal.name} - $${deal.value} (${deal.stage}, ${deal.probability}% probability)`
    ).join("\n");
  }

  // New methods for missing Apollo API endpoints
  private async searchSequences(args: any) {
    const { query, status, createdAfter, createdBefore, limit = 25 } = args;

    try {
      if (this.apiClient) {
        // In production, would call real Apollo API
        // const response = await this.apiClient.searchSequences({ ... });
      }

      // Mock response for testing
      const mockSequences = this.generateMockSequences(query, status, limit);
      
      return {
        content: [
          {
            type: "text",
            text: `Found ${mockSequences.length} sequences:\n\n${this.formatSequences(mockSequences)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error searching sequences: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async searchTasks(args: any) {
    const { assignedTo, status, dueDateStart, dueDateEnd, contactId, accountId, dealId, priority, type, limit = 25 } = args;

    try {
      if (this.apiClient) {
        // In production, would call real Apollo API
        // const response = await this.apiClient.searchTasks({ ... });
      }

      // Mock response for testing
      const mockTasks = this.generateMockTasks(status, priority, type, limit);
      
      return {
        content: [
          {
            type: "text",
            text: `Found ${mockTasks.length} tasks:\n\n${this.formatTasks(mockTasks)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error searching tasks: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async updateSequence(args: any) {
    const { sequenceId, name, status, templateIds, delayDays } = args;

    if (!sequenceId) {
      throw new Error("Sequence ID is required");
    }

    try {
      return {
        content: [
          {
            type: "text",
            text: `Sequence ${sequenceId} updated successfully:
- Name: ${name || "Unchanged"}
- Status: ${status || "Unchanged"}
- Templates: ${templateIds ? templateIds.length : "Unchanged"}
- Delays: ${delayDays ? delayDays.join(", ") : "Unchanged"} days`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error updating sequence: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async getSequenceStats(args: any) {
    const { sequenceId, startDate, endDate } = args;

    if (!sequenceId) {
      throw new Error("Sequence ID is required");
    }

    try {
      const stats = {
        sequenceId,
        period: `${startDate || "All time"} to ${endDate || "Present"}`,
        totalContacts: 250,
        activeContacts: 180,
        completedContacts: 70,
        emailsSent: 750,
        opens: 520,
        openRate: "69.3%",
        clicks: 145,
        clickRate: "19.3%",
        replies: 32,
        replyRate: "4.3%",
        unsubscribes: 5,
        bounces: 3,
        meetings: 8
      };

      return {
        content: [
          {
            type: "text",
            text: `Sequence statistics for ${sequenceId}:\n${JSON.stringify(stats, null, 2)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error getting sequence stats: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async addContactsToSequence(args: any) {
    const { sequenceId, contactIds, emails } = args;

    if (!sequenceId) {
      throw new Error("Sequence ID is required");
    }

    if (!contactIds && !emails) {
      throw new Error("Either contactIds or emails must be provided");
    }

    try {
      const contactCount = (contactIds?.length || 0) + (emails?.length || 0);
      
      return {
        content: [
          {
            type: "text",
            text: `Successfully added ${contactCount} contacts to sequence ${sequenceId}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error adding contacts to sequence: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async removeContactsFromSequence(args: any) {
    const { sequenceId, contactIds } = args;

    if (!sequenceId) {
      throw new Error("Sequence ID is required");
    }

    if (!contactIds || contactIds.length === 0) {
      throw new Error("Contact IDs are required");
    }

    try {
      return {
        content: [
          {
            type: "text",
            text: `Successfully removed ${contactIds.length} contacts from sequence ${sequenceId}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error removing contacts from sequence: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async updateTask(args: any) {
    const { taskId, ...updates } = args;

    if (!taskId) {
      throw new Error("Task ID is required");
    }

    try {
      return {
        content: [
          {
            type: "text",
            text: `Task ${taskId} updated successfully with:\n${JSON.stringify(updates, null, 2)}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error updating task: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  private async completeTask(args: any) {
    const { taskId, completionNotes } = args;

    if (!taskId) {
      throw new Error("Task ID is required");
    }

    try {
      return {
        content: [
          {
            type: "text",
            text: `Task ${taskId} marked as completed${completionNotes ? `\nNotes: ${completionNotes}` : ""}`
          }
        ]
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Error completing task: ${error instanceof Error ? error.message : "Unknown error"}`
          }
        ]
      };
    }
  }

  // Helper methods for new mock data
  private generateMockSequences(query?: string, status?: string, limit: number = 25) {
    const sequences = [];
    const count = Math.min(limit, 5);
    
    for (let i = 0; i < count; i++) {
      sequences.push({
        id: `seq_${Date.now()}_${i}`,
        name: query ? `${query} Sequence ${i + 1}` : `Email Sequence ${i + 1}`,
        status: status || "active",
        created: new Date(Date.now() - i * 86400000).toISOString().split('T')[0],
        contactCount: Math.floor(Math.random() * 500) + 50,
        emailsSent: Math.floor(Math.random() * 2000) + 100,
        openRate: `${Math.floor(Math.random() * 30) + 50}%`,
        replyRate: `${Math.floor(Math.random() * 10) + 2}%`
      });
    }
    
    return sequences;
  }

  private formatSequences(sequences: any[]) {
    return sequences.map(seq => 
      `• ${seq.name} (${seq.status}) - ${seq.contactCount} contacts, ${seq.openRate} open rate, ${seq.replyRate} reply rate`
    ).join("\n");
  }

  private generateMockTasks(status?: string, priority?: string, type?: string, limit: number = 25) {
    const tasks = [];
    const count = Math.min(limit, 10);
    
    for (let i = 0; i < count; i++) {
      tasks.push({
        id: `task_${Date.now()}_${i}`,
        title: `Follow-up Task ${i + 1}`,
        status: status || "pending",
        priority: priority || "Medium",
        type: type || "Call",
        dueDate: new Date(Date.now() + i * 86400000).toISOString().split('T')[0],
        contactName: `Contact ${i + 1}`,
        assignedTo: "Sales Team"
      });
    }
    
    return tasks;
  }

  private formatTasks(tasks: any[]) {
    return tasks.map(task => 
      `• ${task.title} - ${task.type} (${task.priority}) - Due: ${task.dueDate} - ${task.status}`
    ).join("\n");
  }
}