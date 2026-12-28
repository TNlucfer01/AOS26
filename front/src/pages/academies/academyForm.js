// AOS26: the academy details form, shared by "Add academy" (the dialog) and
// the full Add/Edit academy page, so the two can't drift apart.
import { isReady, planToBody } from './plan.js';
import { checkEmail, checkPhone } from '../../lib/validate.js';

/** A blank academy form. */
export const EMPTY_ACADEMY = {
  name: '',
  description: '',
  ownerName: '',
  phone: '',
  whatsapp: '',
  whatsappSame: true,
  email: '',
  address: '',
  logo: null,
};

/**
 * Builds the API body. When the owner marks the first plan as paid now, the
 * plan goes in too, with its own box errors.
 * @returns {[object, Record<string, string>]} the body and any box errors
 */
export function academyToBody(form, { withPlan, packages, plan, sendBy }) {
  const body = {
    name: form.name,
    description: form.description,
    ownerName: form.ownerName,
    phone: form.phone,
    whatsapp: form.whatsappSame ? form.phone : form.whatsapp,
    email: form.email,
    address: form.address,
    logo: form.logo,
  };
  // Every empty box at once: the server names only the first one it finds.
  const found = {};
  if (!form.name.trim()) found.name = "Enter the academy's name.";
  if (!form.ownerName.trim()) found.ownerName = "Enter the owner's name.";
  checkPhone(found, 'phone', form.phone);
  checkEmail(found, 'email', form.email);
  if (!form.whatsappSame) {
    checkPhone(found, 'whatsapp', form.whatsapp, { required: false });
  }
  if (!withPlan || !packages?.some(isReady)) return [body, found];
  const [planBody, planErrors] = planToBody(plan);
  body.plan = planBody;
  body.sendBy = sendBy;
  return [body, { ...found, ...planErrors }];
}

/**
 * For useFormSubmit's mapField: "same as phone" sends the phone as WhatsApp,
 * so a WhatsApp error belongs under the Phone box.
 */
export function academyErrorField(form) {
  return (field) => (field === 'whatsapp' && form.whatsappSame ? 'phone' : field);
}
