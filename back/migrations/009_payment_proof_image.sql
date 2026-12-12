-- AOS26: a picture the owner attaches when marking a payment paid by hand
-- (a UPI screenshot, a cheque photo), as proof. Stored as a small JPEG
-- data URL; the website shrinks the picture before sending it.
SET search_path TO aos26, public;

ALTER TABLE payments ADD COLUMN proof_image text;
