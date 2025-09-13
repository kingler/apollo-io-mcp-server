/**
 * Unit tests for src/credit-tracker.ts
 * Testing Apollo credit tracking functionality
 */

import { describe, test, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { CreditTracker, CreditBalance, CreditUsage } from '../../src/credit-tracker';

describe('CreditTracker', () => {
  let tracker: CreditTracker;

  beforeEach(() => {
    // Clear any existing instance
    (CreditTracker as any).instance = undefined;
    
    // Clear global storage
    if (typeof global !== 'undefined') {
      (global as any).__apolloCreditMonth = undefined;
      (global as any).__apolloCreditUsage = undefined;
    }
    
    tracker = CreditTracker.getInstance('BASIC');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getInstance', () => {
    test('should create singleton instance', () => {
      const instance1 = CreditTracker.getInstance();
      const instance2 = CreditTracker.getInstance();
      expect(instance1).toBe(instance2);
    });

    test('should create instance with BASIC plan by default', () => {
      const balance = tracker.getBalance();
      expect(balance.total_credits).toBe(1000);
    });

    test('should create instance with PROFESSIONAL plan', () => {
      (CreditTracker as any).instance = undefined;
      const proTracker = CreditTracker.getInstance('PROFESSIONAL');
      const balance = proTracker.getBalance();
      expect(balance.total_credits).toBe(5000);
    });

    test('should create instance with ORGANIZATION plan', () => {
      (CreditTracker as any).instance = undefined;
      const orgTracker = CreditTracker.getInstance('ORGANIZATION');
      const balance = orgTracker.getBalance();
      expect(balance.total_credits).toBe(10000);
    });
  });

  describe('trackEmailReveal', () => {
    test('should track single email reveal', () => {
      tracker.trackEmailReveal();
      const balance = tracker.getBalance();
      expect(balance.used_credits).toBe(1);
      expect(balance.usage_breakdown?.email_credits).toBe(1);
    });

    test('should track multiple email reveals', () => {
      tracker.trackEmailReveal(5);
      const balance = tracker.getBalance();
      expect(balance.used_credits).toBe(5);
      expect(balance.usage_breakdown?.email_credits).toBe(5);
    });

    test('should accumulate email reveals', () => {
      tracker.trackEmailReveal(3);
      tracker.trackEmailReveal(2);
      const balance = tracker.getBalance();
      expect(balance.used_credits).toBe(5);
      expect(balance.usage_breakdown?.email_credits).toBe(5);
    });
  });

  describe('trackPhoneReveal', () => {
    test('should track single phone reveal', () => {
      tracker.trackPhoneReveal();
      const balance = tracker.getBalance();
      expect(balance.used_credits).toBe(1);
      expect(balance.usage_breakdown?.phone_credits).toBe(1);
    });

    test('should track multiple phone reveals', () => {
      tracker.trackPhoneReveal(3);
      const balance = tracker.getBalance();
      expect(balance.used_credits).toBe(3);
      expect(balance.usage_breakdown?.phone_credits).toBe(3);
    });
  });

  describe('trackContactExport', () => {
    test('should track single contact export', () => {
      tracker.trackContactExport();
      const balance = tracker.getBalance();
      expect(balance.used_credits).toBe(1);
      expect(balance.usage_breakdown?.export_credits).toBe(1);
    });

    test('should track bulk contact exports', () => {
      tracker.trackContactExport(10);
      const balance = tracker.getBalance();
      expect(balance.used_credits).toBe(10);
      expect(balance.usage_breakdown?.export_credits).toBe(10);
    });
  });

  describe('trackSearch', () => {
    test('should track search with no reveals (free)', () => {
      const creditsUsed = tracker.trackSearch();
      expect(creditsUsed).toBe(0);
      const balance = tracker.getBalance();
      expect(balance.used_credits).toBe(0);
    });

    test('should track search with email reveals', () => {
      const creditsUsed = tracker.trackSearch({ emails: 5 });
      expect(creditsUsed).toBe(5);
      const balance = tracker.getBalance();
      expect(balance.used_credits).toBe(5);
    });

    test('should track search with phone reveals', () => {
      const creditsUsed = tracker.trackSearch({ phones: 3 });
      expect(creditsUsed).toBe(3);
      const balance = tracker.getBalance();
      expect(balance.used_credits).toBe(3);
    });

    test('should track search with both email and phone reveals', () => {
      const creditsUsed = tracker.trackSearch({ emails: 5, phones: 3 });
      expect(creditsUsed).toBe(8);
      const balance = tracker.getBalance();
      expect(balance.used_credits).toBe(8);
      expect(balance.usage_breakdown?.email_credits).toBe(5);
      expect(balance.usage_breakdown?.phone_credits).toBe(3);
    });
  });

  describe('getBalance', () => {
    test('should return initial balance with no usage', () => {
      const balance = tracker.getBalance();
      expect(balance).toEqual({
        total_credits: 1000,
        used_credits: 0,
        remaining_credits: 1000,
        usage_breakdown: {
          email_credits: 0,
          phone_credits: 0,
          export_credits: 0
        }
      });
    });

    test('should calculate balance after mixed usage', () => {
      tracker.trackEmailReveal(10);
      tracker.trackPhoneReveal(5);
      tracker.trackContactExport(15);
      
      const balance = tracker.getBalance();
      expect(balance.total_credits).toBe(1000);
      expect(balance.used_credits).toBe(30);
      expect(balance.remaining_credits).toBe(970);
      expect(balance.usage_breakdown).toEqual({
        email_credits: 10,
        phone_credits: 5,
        export_credits: 15
      });
    });

    test('should not allow negative remaining credits', () => {
      tracker.trackEmailReveal(1500); // More than monthly limit
      const balance = tracker.getBalance();
      expect(balance.remaining_credits).toBe(0);
      expect(balance.used_credits).toBe(1500);
    });
  });

  describe('hasCreditsFor', () => {
    test('should return true when enough credits available', () => {
      const hasCredits = tracker.hasCreditsFor({ emails: 10, phones: 5 });
      expect(hasCredits).toBe(true);
    });

    test('should return false when not enough credits', () => {
      tracker.trackEmailReveal(995); // Use most credits
      const hasCredits = tracker.hasCreditsFor({ emails: 10 }); // Need 10 more
      expect(hasCredits).toBe(false);
    });

    test('should handle empty operation request', () => {
      const hasCredits = tracker.hasCreditsFor({});
      expect(hasCredits).toBe(true);
    });

    test('should calculate credits for complex operations', () => {
      tracker.trackEmailReveal(900);
      const hasCredits = tracker.hasCreditsFor({ 
        emails: 50, 
        phones: 30, 
        exports: 20 
      });
      expect(hasCredits).toBe(true); // Needs 100, has 100 remaining
      
      const hasCredits2 = tracker.hasCreditsFor({ 
        emails: 51, 
        phones: 30, 
        exports: 20 
      });
      expect(hasCredits2).toBe(false); // Needs 101, has 100 remaining
    });
  });

  describe('getWarningStatus', () => {
    test('should return normal status with sufficient credits', () => {
      const status = tracker.getWarningStatus();
      expect(status).toBe('normal');
    });

    test('should return warning status when below 20%', () => {
      tracker.trackEmailReveal(850); // Use 85% of credits
      const status = tracker.getWarningStatus();
      expect(status).toBe('warning');
    });

    test('should return critical status when below 5%', () => {
      tracker.trackEmailReveal(960); // Use 96% of credits
      const status = tracker.getWarningStatus();
      expect(status).toBe('critical');
    });

    test('should handle edge cases for warning thresholds', () => {
      // Exactly 20% remaining
      tracker.trackEmailReveal(800);
      expect(tracker.getWarningStatus()).toBe('normal');
      
      // Just under 20% remaining
      tracker.trackEmailReveal(1);
      expect(tracker.getWarningStatus()).toBe('warning');
      
      // Reset and test 5% threshold
      tracker.resetUsage();
      tracker.trackEmailReveal(950); // Exactly 5% remaining
      expect(tracker.getWarningStatus()).toBe('warning'); // 5% is still warning
      
      tracker.trackEmailReveal(1); // Just under 5%
      expect(tracker.getWarningStatus()).toBe('critical');
    });
  });

  describe('resetUsage', () => {
    test('should reset all usage to zero', () => {
      tracker.trackEmailReveal(10);
      tracker.trackPhoneReveal(5);
      tracker.trackContactExport(15);
      
      tracker.resetUsage();
      
      const balance = tracker.getBalance();
      expect(balance.used_credits).toBe(0);
      expect(balance.remaining_credits).toBe(1000);
      expect(balance.usage_breakdown).toEqual({
        email_credits: 0,
        phone_credits: 0,
        export_credits: 0
      });
    });
  });

  describe('formatBalance', () => {
    test('should format balance with normal status', () => {
      const balance = tracker.getBalance();
      const formatted = CreditTracker.formatBalance(balance);
      expect(formatted).toBe('✅ Credits: 1000/1000 (0.0% used)');
    });

    test('should format balance with warning status', () => {
      tracker.trackEmailReveal(850);
      const balance = tracker.getBalance();
      const formatted = CreditTracker.formatBalance(balance);
      expect(formatted).toBe('⚠️ Credits: 150/1000 (85.0% used)');
    });

    test('should format balance with critical status', () => {
      tracker.trackEmailReveal(960);
      const balance = tracker.getBalance();
      const formatted = CreditTracker.formatBalance(balance);
      expect(formatted).toBe('🚨 Credits: 40/1000 (96.0% used)');
    });

    test('should handle decimal percentages correctly', () => {
      tracker.trackEmailReveal(333);
      const balance = tracker.getBalance();
      const formatted = CreditTracker.formatBalance(balance);
      expect(formatted).toBe('✅ Credits: 667/1000 (33.3% used)');
    });
  });

  describe('Monthly usage persistence', () => {
    test('should save usage to global storage', () => {
      tracker.trackEmailReveal(5);
      
      expect((global as any).__apolloCreditUsage).toBeDefined();
      expect((global as any).__apolloCreditUsage.emailsRevealed).toBe(5);
      expect((global as any).__apolloCreditMonth).toBeDefined();
    });

    test('should load usage from global storage', () => {
      // Set up stored usage
      const now = new Date();
      const currentMonth = `${now.getFullYear()}-${now.getMonth()}`;
      (global as any).__apolloCreditMonth = currentMonth;
      (global as any).__apolloCreditUsage = {
        emailsRevealed: 20,
        phonesRevealed: 10,
        contactsExported: 5,
        timestamp: now
      };

      // Create new instance - should load stored usage
      (CreditTracker as any).instance = undefined;
      const newTracker = CreditTracker.getInstance();
      const balance = newTracker.getBalance();
      
      expect(balance.used_credits).toBe(35);
      expect(balance.usage_breakdown?.email_credits).toBe(20);
      expect(balance.usage_breakdown?.phone_credits).toBe(10);
      expect(balance.usage_breakdown?.export_credits).toBe(5);
    });

    test('should reset usage for new month', () => {
      // Set up old month's usage
      const lastMonth = new Date();
      lastMonth.setMonth(lastMonth.getMonth() - 1);
      const oldMonth = `${lastMonth.getFullYear()}-${lastMonth.getMonth()}`;
      (global as any).__apolloCreditMonth = oldMonth;
      (global as any).__apolloCreditUsage = {
        emailsRevealed: 100,
        phonesRevealed: 50,
        contactsExported: 25,
        timestamp: lastMonth
      };

      // Create new instance - should reset for new month
      (CreditTracker as any).instance = undefined;
      const newTracker = CreditTracker.getInstance();
      const balance = newTracker.getBalance();
      
      expect(balance.used_credits).toBe(0);
      expect(balance.remaining_credits).toBe(1000);
    });
  });

  describe('Credit cost constants', () => {
    test('should have correct credit costs', () => {
      const costs = (CreditTracker as any).CREDIT_COSTS;
      expect(costs.EMAIL_REVEAL).toBe(1);
      expect(costs.PHONE_REVEAL).toBe(1);
      expect(costs.CONTACT_EXPORT).toBe(1);
      expect(costs.BASIC_SEARCH).toBe(0);
    });

    test('should have correct plan limits', () => {
      const limits = (CreditTracker as any).PLAN_LIMITS;
      expect(limits.BASIC).toBe(1000);
      expect(limits.PROFESSIONAL).toBe(5000);
      expect(limits.ORGANIZATION).toBe(10000);
    });
  });
});