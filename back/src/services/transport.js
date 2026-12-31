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
    send: ({ to, subject, text, secrets, signal }) => mailer.send({ to, subject, text, secrets, signal }),
  }),
  whatsapp: () => {
    const ready = !whyNoWhatsapp();
    return {
      ready,
      notReady: `Not sent: ${whyNoWhatsapp()}`,
      send: ready
        ? ({ to, text, whatsappTemplate, signal }) =>
            whatsapp.send({ to, text, template: whatsappTemplate, signal })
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

const LIMIT_SECONDS = 20; // the apps give up after 60, and a login goes out on two channels

/**
 * The same transport, but a provider that never answers counts as refused. Without
 * this, one email that hangs would hold up every reminder after it. `signal` also
 * ends the call itself, where the adapter can, so it can't go out later after all.
 */
function withLimit(transport) {
  return {
    ...transport,
    async send(message) {
      const call = new AbortController();
      let timer;
      const limit = new Promise((_, refuse) => {
        timer = setTimeout(() => {
          refuse(new Error(`Not sent: no answer from the provider in ${LIMIT_SECONDS} seconds.`));
          call.abort();
        }, LIMIT_SECONDS * 1000);
      });
      try {
        return await Promise.race([transport.send({ ...message, signal: call.signal }), limit]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

// These go to a provider outside. In-app messages and phone alerts save a row
// first, and each push has its own limit (push.service.js).
const LIMITED = new Set(['email', 'whatsapp']);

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
  const transport = swapped[channel] ?? make();
  return LIMITED.has(channel) ? withLimit(transport) : transport;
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
