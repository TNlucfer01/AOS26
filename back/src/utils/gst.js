// AOS26: 18% GST calculation helpers (all amounts in paise).

export const GST_PERCENT = 18;

/** 18% GST on a base amount in paise, rounded to nearest paisa. */
export function gstFromBase(basePaise) {
  return Math.round(basePaise * (GST_PERCENT / 100));
}

/** Base amount + 18% GST in paise. */
export function withGst(basePaise) {
  return basePaise + gstFromBase(basePaise);
}

/**
 * Split a GST-inclusive total into { baseAmountPaise, gstPaise } so that
 * baseAmountPaise + gstPaise === totalPaise always holds.
 */
export function splitGstFromTotal(totalPaise) {
  const baseAmountPaise = Math.round(totalPaise / (1 + GST_PERCENT / 100));
  return {
    baseAmountPaise,
    gstPaise: totalPaise - baseAmountPaise,
  };
}
