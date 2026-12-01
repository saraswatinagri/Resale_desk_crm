import { useState, useCallback } from 'react';
import { toast } from '../utils/toast';
import type { ResaleLead } from '../types/crm';

export interface LeadWhatsAppActionOptions {
  e?: React.MouseEvent;
  forceConnectModal?: boolean;
}

/**
 * Shared WhatsApp action hook replicating Saraswati Nagri CRM workflow.
 * Opens in-CRM WhatsApp chat window directly while backend handles gateway dispatch.
 */
export function useLeadWhatsAppAction(onOpenCrmChat?: (lead: ResaleLead) => void) {
  const [activeLead, setActiveLead] = useState<ResaleLead | null>(null);

  const startWhatsAppForLead = useCallback(
    (lead: ResaleLead, opts?: LeadWhatsAppActionOptions) => {
      opts?.e?.stopPropagation();
      const ph = lead.whatsapp || lead.phone;
      if (!ph) {
        toast.error('No WhatsApp number on file for this lead');
        return;
      }

      setActiveLead(lead);
      if (onOpenCrmChat) {
        onOpenCrmChat(lead);
      }
    },
    [onOpenCrmChat]
  );

  const closeChat = useCallback(() => {
    setActiveLead(null);
  }, []);

  return {
    startWhatsAppForLead,
    connectModal: null,
    activeLead,
    setActiveLead,
    isChatOpen: Boolean(activeLead),
    closeChat,
    openConnectModal: () => {},
  };
}
