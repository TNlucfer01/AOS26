// AOS26: what the Add / Edit student form sends to the API.

/**
 * student: the one being edited, or null to add. An edit names the Level only
 * when the owner changed it, with the Level the form showed: the server refuses
 * it if the student was promoted in the meantime.
 */
export function studentToBody(form, student) {
  const level = Number(form.level);
  const details = {
    name: form.name,
    fatherName: form.fatherName,
    motherName: form.motherName,
    parentPhone: form.parentPhone,
    whatsapp: form.whatsapp,
    email: form.email,
  };
  if (!student) return { ...details, level, academyId: Number(form.academyId) };
  if (level === Number(student.level)) return details;
  return { ...details, level, fromLevel: Number(student.level) };
}
