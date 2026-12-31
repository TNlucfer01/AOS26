// AOS26: the Message transport seam (spec #55, ticket #58, D-73).
//
// Every channel (email, WhatsApp, in-app, Phone alert) has one transport: { ready, notReady, send }.
//   ready    = is a real provider set up, with the settings it needs, so a message really goes?
//   notReady = the words the message log shows when it isn't
//   send     = hands one message to the provider; throws when it refuses
// The adapters (email: log, Resend, Brevo, SMTP; WhatsApp: none, Meta) stay in
// mail.service.js and whatsapp.service.js. The transport is chosen from the
// settings each time a message goes, so changing a setting needs no restart.
// Tests swap a channel for the in-memory transport with useTransports().

import { mailer, whyNoEmail } from './mail.service.js';
import { whatsapp, whyNoWhatsapp } from './whatsapp.service.js';
import { sendInApp } from './inApp.service.js';
import { sendPhoneAlert } from './phoneAlert.service.js';
import { pushSender } from './push.service.js';

const fromSettings = {
  email: () => ({
    // MAIL_PROVIDER=log still "sends": it prints the email in the server log.
    ready: !whyNoEmail(),
    notReady: `Not sent: ${whyNoEmail()}`,
    send: ({ to, subject, text, secrets }) => mailer.send({ to, subject, text, secrets }),
  }),
  whatsapp: () => {
    const ready = !whyNoWhatsapp();
    return {
      ready,
      notReady: `Not sent: ${whyNoWhatsapp()}`,
      send: ready
        ? ({ to, text, whatsappTemplate }) => whatsapp.send({ to, text, template: whatsappTemplate })
        : async () => {},
    };
  },
  // In-app (#98, AD-20): always ready. send saves the inbox entry, then
  // pushes through FCM only when a key and a device token exist.
  in_app: () => ({
    ready: true,
    notReady: '',
    send: (msg) => sendInApp(msg),
  }),
  // To the academy's phones (Academy app #184). Ready once the Firebase key is set.
  phone_alert: () => ({
    ready: pushSender() !== null,
    notReady: "Not sent: phone alerts aren't set up yet.",
    send: (msg) => sendPhoneAlert(msg),
  }),
};

let swapped = {};

/** One line per channel for the server's log when it starts: set up, or what is missing. */
export function channelsAtStart() {
  return Object.keys(fromSettings).map((channel) => {
    const { ready, notReady } = transportFor(channel);
    return `Messages by ${channel}: ${ready ? 'set up.' : notReady}`;
  });
}

/** The transport for one channel ('email', 'whatsapp', 'in_app' or 'phone_alert'). */
export function transportFor(channel) {
  const make = fromSettings[channel];
  if (!make) throw new Error(`Unknown message channel "${channel}".`);
  return swapped[channel] ?? make();
}

/**
 * For tests: a transport that keeps each message in `sent` instead of sending.
 * `fail` makes every send throw with that message.
 */
export function memoryTransport({
  ready = true,
  fail = null,
  notReady = 'Not sent: test transport is off.',
} = {}) {
  const sent = [];
  return {
    ready,
    notReady,
    sent,
    async send(message) {
      if (fail) throw new Error(fail);
      sent.push(message);
    },
  };
}

/** For tests: use these transports instead of the settings. Returns a function that undoes it. */
export function useTransports(map) {
  swapped = { ...swapped, ...map };
  return () => {
    swapped = {};
  };
}
