import React from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { useCateringAgreement, CateringAgreementTerms, DEFAULT_TERMS } from '@/hooks/useCateringAgreement';

interface StandardTermsAndConditionsProps {
  eventType?: 'standard' | 'wedding' | 'government';
}

/** The agreement as plain reading text; the caller supplies the frame (a dialog on the customer's page). */
export function StandardTermsAndConditions({ eventType = 'standard' }: StandardTermsAndConditionsProps) {
  const { data: terms, isLoading } = useCateringAgreement();

  if (isLoading) {
    return <Skeleton className="h-64 w-full" />;
  }

  const agreementTerms = terms || DEFAULT_TERMS;

  // Add government-specific terms if applicable
  const sections = eventType === 'government'
    ? [...agreementTerms.sections, {
        title: "Government Contract Compliance",
        description: "Tax-exempt status applies. PO number required for billing."
      }]
    : agreementTerms.sections;

  return (
    <div className="space-y-5 text-sm leading-relaxed">
      <div>
        <h3 className="font-medium text-foreground">{agreementTerms.agreement_title}</h3>
        <p className="mt-1 text-muted-foreground">{agreementTerms.intro_text}</p>
      </div>

      {sections.map((section, idx) => (
        <div key={idx}>
          <h4 className="font-medium text-foreground">{section.title}</h4>
          {section.description && <p className="mt-1 text-muted-foreground">{section.description}</p>}
          {section.items && section.items.length > 0 && (
            <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
              {section.items.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
          )}
        </div>
      ))}

      <div className="border-t border-border pt-4">
        <p className="font-medium text-foreground">{agreementTerms.acceptance_text}</p>
        <p className="mt-1 text-muted-foreground">{agreementTerms.closing_text}</p>
        <p className="mt-4 font-medium text-foreground">{agreementTerms.owner_signature.name}</p>
        <p className="text-xs text-muted-foreground">{agreementTerms.owner_signature.title}</p>
      </div>
    </div>
  );
}

// Generate HTML version for emails
export function StandardTermsHTML(eventType: 'standard' | 'wedding' | 'government' = 'standard'): string {
  const terms = DEFAULT_TERMS;
  
  const sections = eventType === 'government' 
    ? [...terms.sections, {
        title: "Government Contract Compliance",
        description: "Tax-exempt status applies. PO number required for billing."
      }]
    : terms.sections;
  
  return `
    <div style="font-family: Georgia, serif; padding: 24px; background: #f9fafb; border-radius: 12px; margin: 24px 0;">
      <h3 style="color: #DC143C; margin: 0 0 16px 0; font-size: 20px; display: flex; align-items: center; gap: 8px;">
        📝 ${terms.agreement_title}
      </h3>
      
      <p style="color: #666; font-size: 13px; line-height: 1.6; margin: 0 0 20px 0; font-style: italic;">
        ${terms.intro_text}
      </p>
      
      ${sections.map(section => `
        <div style="margin-bottom: 20px;">
          <h4 style="color: #333; font-size: 15px; font-weight: 600; margin: 0 0 8px 0; border-bottom: 2px solid #FFD700; padding-bottom: 4px;">
            ${section.title}
          </h4>
          ${section.description ? `<p style="color: #666; font-size: 13px; line-height: 1.6; margin: 0 0 8px 0;">${section.description}</p>` : ''}
          ${section.items && section.items.length > 0 ? `
            <ul style="margin: 0; padding-left: 20px;">
              ${section.items.map(item => `<li style="color: #666; font-size: 13px; line-height: 1.6; margin-bottom: 6px;">${item}</li>`).join('')}
            </ul>
          ` : ''}
        </div>
      `).join('')}
      
      <div style="background: #fff; padding: 16px; border-radius: 8px; margin-top: 20px; border-left: 4px solid #FFD700;">
        <p style="font-size: 13px; color: #333; margin: 0 0 8px 0; font-weight: 600;">
          ${terms.acceptance_text}
        </p>
        <p style="font-size: 13px; color: #666; margin: 0; font-style: italic;">
          ${terms.closing_text}
        </p>
      </div>
      
      <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #ddd; display: flex; align-items: center; gap: 12px;">
        <div style="width: 48px; height: 48px; border-radius: 50%; background: linear-gradient(135deg, #DC143C, #B01030); display: flex; align-items: center; justify-content: center; color: white; font-size: 20px;">
          ✍️
        </div>
        <div>
          <p style="margin: 0; font-weight: 600; color: #333; font-size: 14px;">${terms.owner_signature.name}</p>
          <p style="margin: 4px 0 0 0; font-size: 12px; color: #666;">${terms.owner_signature.title}</p>
        </div>
      </div>
    </div>
  `;
}
