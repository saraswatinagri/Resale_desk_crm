import assert from 'node:assert/strict';
import {
  RESALE_BUY,
  RESALE_SELL,
  RESALE_RENT_OUT,
  RESALE_RENT_SEEK,
  isResaleIntent,
  dbStatusToLeadStage,
  leadStageToDbStatus,
  formatBudgetShort,
} from './resale.ts';
import { canUserCallLead, canUserDeleteLead, isManagerRole } from './lead-permissions.ts';
import type { CrmUserProfile, ResaleLead } from '../types/crm.ts';

// 1. Resale intent classification
assert.equal(isResaleIntent(RESALE_BUY), true);
assert.equal(isResaleIntent(RESALE_SELL), true);
assert.equal(isResaleIntent(RESALE_RENT_OUT), true);
assert.equal(isResaleIntent(RESALE_RENT_SEEK), true);
assert.equal(isResaleIntent('Residential Plot'), false);
assert.equal(isResaleIntent(null), false);

// 2. Stage bidirectional mapping
assert.equal(dbStatusToLeadStage('New Inquiry'), 'new');
assert.equal(dbStatusToLeadStage('Site Visit Scheduled'), 'visit_scheduled');
assert.equal(leadStageToDbStatus('token_received'), 'Token Paid');
assert.equal(leadStageToDbStatus('closed'), 'Converted');

// 3. Budget formatter
assert.equal(formatBudgetShort(2500000, 4500000), '₹25L - ₹45L');
assert.equal(formatBudgetShort(10000000, 10000000), '₹1 Cr+');

// 4. Permissions checks
const sagarUser: CrmUserProfile = {
  id: 'a342167a-c988-49cc-b304-29aed3fc81b4',
  fullName: 'Sagar Madhukar kamble',
  email: 'sagark.ssgroup@gmail.com',
  phone: '8483014688',
  role: 'Sales Agent',
  avatar: 'S',
  color: '#7c3aed',
  isActive: true,
};

const sampleLead: ResaleLead = {
  id: 'lead-1',
  leadCode: 'L-1001',
  name: 'Test Buyer',
  phone: '9822304910',
  entity: 'Saraswati Nagri',
  intent: RESALE_BUY,
  propertyCategory: 'flat',
  bhkPreference: ['2 BHK'],
  preferredLocalities: ['Besa'],
  budgetDisplay: '₹45L',
  timeline: 'immediate',
  source: 'Website',
  priority: 'hot',
  stage: 'new',
  assignedTo: 'Sagar Madhukar kamble',
  assignedToId: sagarUser.id,
  notes: '',
  callLogs: [],
  visits: [],
  interestedPropertyIds: [],
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

assert.equal(canUserCallLead(sagarUser, sampleLead).canCall, true);
assert.equal(canUserDeleteLead(sagarUser), false);
assert.equal(isManagerRole('Super Admin'), true);

console.log('resale desk unit tests passed');
