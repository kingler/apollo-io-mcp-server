/**
 * Apollo Credit Tracker
 * 
 * Since Apollo doesn't expose credit balance via API, we track usage locally
 * Based on pricing documentation: https://docs.apollo.io/docs/api-pricing
 */

export interface CreditUsage {
  emailsRevealed: number;
  phonesRevealed: number;
  contactsExported: number;
  timestamp: Date;
}

export interface CreditBalance {
  total_credits: number;
  used_credits: number;
  remaining_credits: number;
  usage_breakdown?: {
    email_credits: number;
    phone_credits: number;
    export_credits: number;
  };
}

export class CreditTracker {
  private static instance: CreditTracker;
  private monthlyLimit: number;
  private currentUsage: CreditUsage;
  private usageHistory: CreditUsage[] = [];

  // Apollo pricing per documentation
  private static readonly CREDIT_COSTS = {
    EMAIL_REVEAL: 1,      // 1 credit per email revealed
    PHONE_REVEAL: 1,      // 1 credit per phone revealed  
    CONTACT_EXPORT: 1,    // 1 credit per contact exported
    BASIC_SEARCH: 0       // Search without reveal is free
  };

  // Plan limits (can be configured)
  private static readonly PLAN_LIMITS = {
    BASIC: 1000,          // Basic plan: 1000 credits/month
    PROFESSIONAL: 5000,   // Professional: 5000 credits/month
    ORGANIZATION: 10000   // Organization: 10000 credits/month
  };

  private constructor(planType: 'BASIC' | 'PROFESSIONAL' | 'ORGANIZATION' = 'BASIC') {
    this.monthlyLimit = CreditTracker.PLAN_LIMITS[planType];
    this.currentUsage = this.getOrResetMonthlyUsage();
  }

  static getInstance(planType?: 'BASIC' | 'PROFESSIONAL' | 'ORGANIZATION'): CreditTracker {
    if (!CreditTracker.instance) {
      CreditTracker.instance = new CreditTracker(planType);
    }
    return CreditTracker.instance;
  }

  /**
   * Get or reset monthly usage based on current date
   */
  private getOrResetMonthlyUsage(): CreditUsage {
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${now.getMonth()}`;
    
    // Check if we have stored usage for current month
    const storedMonth = this.getStoredMonth();
    
    if (storedMonth !== currentMonth) {
      // New month, reset usage
      return {
        emailsRevealed: 0,
        phonesRevealed: 0,
        contactsExported: 0,
        timestamp: now
      };
    }
    
    // Return stored usage or default
    return this.loadStoredUsage() || {
      emailsRevealed: 0,
      phonesRevealed: 0,
      contactsExported: 0,
      timestamp: now
    };
  }

  /**
   * Track email reveals
   */
  trackEmailReveal(count: number = 1): void {
    this.currentUsage.emailsRevealed += count;
    this.saveUsage();
  }

  /**
   * Track phone reveals
   */
  trackPhoneReveal(count: number = 1): void {
    this.currentUsage.phonesRevealed += count;
    this.saveUsage();
  }

  /**
   * Track contact exports
   */
  trackContactExport(count: number = 1): void {
    this.currentUsage.contactsExported += count;
    this.saveUsage();
  }

  /**
   * Track a search operation
   */
  trackSearch(revealed: { emails?: number; phones?: number } = {}): number {
    let creditsUsed = 0;
    
    if (revealed.emails) {
      this.trackEmailReveal(revealed.emails);
      creditsUsed += revealed.emails * CreditTracker.CREDIT_COSTS.EMAIL_REVEAL;
    }
    
    if (revealed.phones) {
      this.trackPhoneReveal(revealed.phones);
      creditsUsed += revealed.phones * CreditTracker.CREDIT_COSTS.PHONE_REVEAL;
    }
    
    return creditsUsed;
  }

  /**
   * Get current credit balance
   */
  getBalance(): CreditBalance {
    const totalUsed = this.calculateTotalCredits();
    const remaining = Math.max(0, this.monthlyLimit - totalUsed);
    
    return {
      total_credits: this.monthlyLimit,
      used_credits: totalUsed,
      remaining_credits: remaining,
      usage_breakdown: {
        email_credits: this.currentUsage.emailsRevealed * CreditTracker.CREDIT_COSTS.EMAIL_REVEAL,
        phone_credits: this.currentUsage.phonesRevealed * CreditTracker.CREDIT_COSTS.PHONE_REVEAL,
        export_credits: this.currentUsage.contactsExported * CreditTracker.CREDIT_COSTS.CONTACT_EXPORT
      }
    };
  }

  /**
   * Calculate total credits used
   */
  private calculateTotalCredits(): number {
    return (
      this.currentUsage.emailsRevealed * CreditTracker.CREDIT_COSTS.EMAIL_REVEAL +
      this.currentUsage.phonesRevealed * CreditTracker.CREDIT_COSTS.PHONE_REVEAL +
      this.currentUsage.contactsExported * CreditTracker.CREDIT_COSTS.CONTACT_EXPORT
    );
  }

  /**
   * Check if we have enough credits for an operation
   */
  hasCreditsFor(operation: { emails?: number; phones?: number; exports?: number }): boolean {
    const requiredCredits = 
      (operation.emails || 0) * CreditTracker.CREDIT_COSTS.EMAIL_REVEAL +
      (operation.phones || 0) * CreditTracker.CREDIT_COSTS.PHONE_REVEAL +
      (operation.exports || 0) * CreditTracker.CREDIT_COSTS.CONTACT_EXPORT;
    
    const balance = this.getBalance();
    return balance.remaining_credits >= requiredCredits;
  }

  /**
   * Get warning status based on remaining credits
   */
  getWarningStatus(): 'critical' | 'warning' | 'normal' {
    const balance = this.getBalance();
    const percentage = (balance.remaining_credits / this.monthlyLimit) * 100;
    
    if (percentage < 5) return 'critical';
    if (percentage < 20) return 'warning';
    return 'normal';
  }

  /**
   * Reset monthly usage (for testing)
   */
  resetUsage(): void {
    this.currentUsage = {
      emailsRevealed: 0,
      phonesRevealed: 0,
      contactsExported: 0,
      timestamp: new Date()
    };
    this.saveUsage();
  }

  /**
   * Storage helpers (in production, use proper persistence)
   */
  private getStoredMonth(): string | null {
    // In production, read from database or file
    // For now, use in-memory storage
    if (typeof global !== 'undefined' && (global as any).__apolloCreditMonth) {
      return (global as any).__apolloCreditMonth;
    }
    return null;
  }

  private loadStoredUsage(): CreditUsage | null {
    // In production, read from database or file
    if (typeof global !== 'undefined' && (global as any).__apolloCreditUsage) {
      return (global as any).__apolloCreditUsage;
    }
    return null;
  }

  private saveUsage(): void {
    // In production, save to database or file
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${now.getMonth()}`;
    
    if (typeof global !== 'undefined') {
      (global as any).__apolloCreditMonth = currentMonth;
      (global as any).__apolloCreditUsage = this.currentUsage;
    }
  }

  /**
   * Format credit balance for display
   */
  static formatBalance(balance: CreditBalance): string {
    const percentage = ((balance.used_credits / balance.total_credits) * 100).toFixed(1);
    const status = CreditTracker.getInstance().getWarningStatus();
    
    let statusEmoji = '✅';
    if (status === 'warning') statusEmoji = '⚠️';
    if (status === 'critical') statusEmoji = '🚨';
    
    return `${statusEmoji} Credits: ${balance.remaining_credits}/${balance.total_credits} (${percentage}% used)`;
  }
}