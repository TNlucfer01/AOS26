// AOS26: how a payment came in, when it is marked paid by hand (Figma D-24,
// D-25): date paid, how it was paid, and a reference or note.
import { Button } from './ui/Button.jsx';
import { TextField } from './ui/TextField.jsx';
import { Select } from './ui/Select.jsx';
import { todayInIndia } from '../lib/dates.js';
import { useRef, useState } from 'react';
import { PAID_BY_OPTIONS, shrinkImage } from '../lib/paid.js';

export function PaidFields({ paid, setPaid, errors = {} }) {
  const set = (key) => (e) => setPaid({ ...paid, [key]: e.target.value });
  const [imageError, setImageError] = useState(null);
  const fileBox = useRef(null);

  async function pickImage(e) {
    const file = e.target.files?.[0];
    setImageError(null);
    if (!file) return;
    try {
      const proofImage = await shrinkImage(file);
      // Onto what is in the boxes now: the owner may have typed while it loaded.
      setPaid((now) => ({ ...now, proofImage }));
    } catch (err) {
      setImageError(err.message);
    }
  }
  function removeImage() {
    fileBox.current.value = ''; // so the same picture can be picked again
    setPaid((now) => ({ ...now, proofImage: '' }));
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField
        label="Paid on"
        type="date"
        value={paid.paidOn}
        max={todayInIndia()}
        onChange={set('paidOn')}
        error={errors.paidOn}
      />
      <Select
        label="Paid by"
        value={paid.paidBy}
        onChange={set('paidBy')}
        options={PAID_BY_OPTIONS}
        error={errors.paidBy}
      />
      <TextField
        label="Reference or note (optional)"
        className="sm:col-span-2"
        value={paid.reference}
        onChange={set('reference')}
        error={errors.reference}
        maxLength={100}
        placeholder="UPI ref, cheque no., …"
      />
      <div className="flex flex-col gap-2 sm:col-span-2">
        <label className="text-sm font-medium text-primary" htmlFor="proof-image">
          Proof picture (optional)
        </label>
        <input
          id="proof-image"
          ref={fileBox}
          type="file"
          accept="image/png,image/jpeg"
          onChange={pickImage}
          className="text-sm"
        />
        <span className="text-xs text-secondary">
          A UPI screenshot or a photo of the cheque or cash receipt.
        </span>
        {(imageError || errors.proofImage) && (
          <span data-refusal className="text-xs text-danger">
            {imageError || errors.proofImage}
          </span>
        )}
        {paid.proofImage && (
          <div className="flex items-start gap-2">
            <img
              src={paid.proofImage}
              alt="Chosen proof"
              className="max-h-32 w-fit rounded-md border border-subtle"
            />
            <Button variant="tertiary" icon="x" onClick={removeImage}>
              Remove
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
