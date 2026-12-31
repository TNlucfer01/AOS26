// AOS26: sends WhatsApp messages.
//
// Which provider is used comes from WHATSAPP_PROVIDER (see config/env.js):
//   none = send nothing; the message is logged as "not sent" (the default)
//   meta = Meta's WhatsApp Cloud API (developers.facebook.com/docs/whatsapp)
//
// Why templates: WhatsApp only lets a business START a chat with an approved
// "template" message. Plain text is allowed only within 24 hours of the
// person writing to you. So each kind of message we send first (login
// details, plan reminder) has its own template, made and approved in Meta's
// WhatsApp Manager. Its name goes in an environment variable, and the values
// fill the {{1}}, {{2}}... gaps in the template's body, in order.
// A message with no template set falls back to plain text, which Meta
// refuses outside that 24-hour window; the refusal is saved in the log.

import { config } from '../config/env.js';
import { missingSettings } from './mail.service.js';

/**
 * Turns a saved phone number into WhatsApp's format: digits only, with the
 * country code. "98765 43210" -> "919876543210", "+91 98765-43210" -> same.
 */
export function whatsappNumber(phone, countryCode = config.whatsapp.countryCode) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length === 10) return `${countryCode}${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `${countryCode}${digits.slice(1)}`;
  return digits;
}

/** Builds the JSON body for Meta's /messages call. */
export function metaBody({ to, text, template }, settings = config.whatsapp) {
  const base = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: whatsappNumber(to, settings.countryCode),
  };
  // shortcut: a test template (like Meta's hello_world) has no gaps, so it replaces every message; empty it once our own templates are approved.
  if (settings.testTemplate) {
    return {
      ...base,
      type: 'template',
      template: { name: settings.testTemplate, language: { code: 'en_US' } },
    };
  }
  if (template?.name) {
    return {
      ...base,
      type: 'template',
      template: {
        name: template.name,
        language: { code: settings.templateLanguage },
        components: [
          {
            type: 'body',
            parameters: template.params.map((value) => ({ type: 'text', text: String(value) })),
          },
        ],
      },
    };
  }
  return { ...base, type: 'text', text: { preview_url: false, body: text } };
}

/**
 * The Meta adapter: async (message) that sends one message and throws on a
 * refusal. Takes the settings and fetch as arguments (D-73, ticket #58), so a
 * test can pass a stand-in fetch and check the request.
 * @param {{ settings?: object, fetch?: Function }} [deps]
 */
export function metaAdapter({ settings = config.whatsapp, fetch = globalThis.fetch } = {}) {
  return async function sendMeta(message) {
    const { token, phoneNumberId, apiVersion } = settings;
    if (!token || !phoneNumberId) {
      throw new Error('WhatsApp not sent: WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID is empty.');
    }
    const res = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      signal: message.signal,
      body: JSON.stringify(metaBody(message, settings)),
    });
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.json()).error?.message ?? '';
      } catch {
        // Not JSON; the status code is enough.
      }
      throw new Error(`WhatsApp refused the message (HTTP ${res.status})${detail ? `: ${detail}` : ''}`);
    }
  };
}

export const WHATSAPP_PROVIDERS = ['none', 'meta'];

/** Why no WhatsApp message can go out, in words for the message log, or null when it can. */
export function whyNoWhatsapp(settings = config.whatsapp) {
  if (settings.provider === 'none') return "WhatsApp isn't set up yet.";
  if (settings.provider !== 'meta') {
    return `WHATSAPP_PROVIDER is "${settings.provider}", which isn't one we know.`;
  }
  const needs = { WHATSAPP_TOKEN: (s) => s.token, WHATSAPP_PHONE_NUMBER_ID: (s) => s.phoneNumberId };
  return missingSettings(needs, settings);
}

// Tests swap the WhatsApp transport for memoryTransport (transport.js) instead.
export const whatsapp = {
  /** Send one message: { to, text, template?: { name, params } }. Throws on failure. */
  async send(message) {
    if (config.whatsapp.provider === 'meta') return metaAdapter()(message);
    throw new Error(
      `Unknown WHATSAPP_PROVIDER "${config.whatsapp.provider}". Known: ${WHATSAPP_PROVIDERS.join(', ')}`,
    );
  },
};
