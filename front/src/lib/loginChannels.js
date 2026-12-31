// AOS26: the channels a login goes on (owner.loginChannels, D-93), in words.
const WORDS = { email: 'email', whatsapp: 'WhatsApp' };

/** ['email', 'whatsapp'] -> "email and WhatsApp" */
export const channelWords = (channels) => channels.map((c) => WORDS[c]).join(' and ');
