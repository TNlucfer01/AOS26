-- AOS26
-- Migration 001: foundation and SaaS tables (M00, used by M01-M07).
--
-- How to read this file:
-- * Every table lives in the schema "aos26" (see server/src/db.js for why).
-- * Money is stored in paise as a whole number (₹499.00 = 49900).
--   Why: decimals like 0.1 + 0.2 don't add up exactly in computers; whole
--   numbers always do.
-- * Status columns are plain text with a CHECK list instead of Postgres
--   ENUM types. Why: adding a new status later is a one-line change.
-- * Times are "timestamptz" (time with time zone), so IST and UTC never mix up.

CREATE SCHEMA IF NOT EXISTS aos26;
SET search_path TO aos26, public;

-- Keeps every table's updated_at column correct without remembering it in code.
CREATE OR REPLACE FUNCTION aos26.set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- The Markitech owner: the only user of the website (D-18).
CREATE TABLE owners (
  -- UUID instead of 1, 2, 3: the ID goes inside the login token, and a random
  -- ID can't be guessed. gen_random_uuid() is built into Postgres 13+.
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                 text NOT NULL CHECK (length(trim(name)) > 0),
  email                text NOT NULL,
  password_hash        text NOT NULL,                 -- bcrypt hash, never the real password
  failed_logins        smallint NOT NULL DEFAULT 0,   -- M01: lock after 5 wrong tries
  locked_until         timestamptz,                   -- M01: locked for 15 minutes
  last_login_at        timestamptz,                   -- M01 sets this on each good login
  -- M01 sets this whenever the password changes or is reset. Any login token
  -- made before this time is refused, so a reset logs out every old session.
  password_changed_at  timestamptz NOT NULL DEFAULT now(),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
-- Emails are compared without caring about capital letters.
CREATE UNIQUE INDEX owners_email_unique ON owners (lower(email));

-- Always exactly 3 packages (D-29), working names Basic / Standard / Pro (D-36).
-- Prices and limits can be empty until the supervisor gives them; the owner
-- can't put an academy on a package while its price is empty.
CREATE TABLE packages (
  id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sort_order             smallint NOT NULL UNIQUE CHECK (sort_order BETWEEN 1 AND 3),
  name                   text NOT NULL,
  price_per_month_paise  integer CHECK (price_per_month_paise >= 0),
  student_limit          integer CHECK (student_limit > 0),
  assessments_per_month  integer CHECK (assessments_per_month > 0),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

-- Add-ons: hidden, never deleted, once bought (D-34).
CREATE TABLE addons (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name               text NOT NULL,
  price_paise        integer NOT NULL CHECK (price_paise >= 0),
  extra_students     integer NOT NULL DEFAULT 0 CHECK (extra_students >= 0),
  extra_assessments  integer NOT NULL DEFAULT 0 CHECK (extra_assessments >= 0),
  is_offered         boolean NOT NULL DEFAULT true,  -- false = hidden from new purchases
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (extra_students > 0 OR extra_assessments > 0)
);

-- An academy (one customer). There is no public sign-up page: the owner adds
-- each academy with "Add academy" on the Academies page (M04).
-- The limits here are the ones in force now;
-- they change on payment (system) or by the owner with a reason (limit_overrides).
CREATE TABLE academies (
  id                           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                         text NOT NULL,
  logo_url                     text,
  description                  text,
  owner_name                   text NOT NULL,
  phone                        text NOT NULL,
  whatsapp                     text,
  email                        text NOT NULL,
  address                      text,
  login_username               text UNIQUE,     -- set when the payment succeeds
  password_hash                text,
  -- pending_payment: added by the owner, not paid yet (how a new academy
  --   pays is still being decided, so nothing uses this yet)
  -- active: paid; expired: plan ended, read-only at once (D-26)
  status                       text NOT NULL DEFAULT 'pending_payment'
                               CHECK (status IN ('pending_payment', 'active', 'expired')),
  student_limit                integer NOT NULL DEFAULT 0 CHECK (student_limit >= 0),
  assessments_per_month_limit  integer NOT NULL DEFAULT 0 CHECK (assessments_per_month_limit >= 0),
  plan_ends_at                 timestamptz,
  created_at                   timestamptz NOT NULL DEFAULT now(),
  updated_at                   timestamptz NOT NULL DEFAULT now()
);
-- Two academies can't share a phone number or email (D-33).
CREATE UNIQUE INDEX academies_phone_unique ON academies (phone);
CREATE UNIQUE INDEX academies_email_unique ON academies (lower(email));
CREATE INDEX academies_status_idx ON academies (status, plan_ends_at);

-- Every payment, from two places:
--   manual:   the owner marks it as paid by hand (cash, UPI, bank transfer).
--             This is how a new academy pays: the owner adds the academy,
--             takes the money outside the system, then records it here.
--   razorpay: paid online through Razorpay (kept for later, e.g. renewals).
CREATE TABLE payments (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  academy_id            bigint NOT NULL REFERENCES academies (id),
  purpose               text NOT NULL
                        CHECK (purpose IN ('new', 'renew', 'upgrade', 'addon', 'competition_fee')),
  amount_paise          integer NOT NULL CHECK (amount_paise >= 0),
  status                text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed')),
  method                text NOT NULL CHECK (method IN ('manual', 'razorpay')),
  -- Manual payments: who recorded it, the UPI or bank reference if any, a note.
  recorded_by_owner_id  uuid REFERENCES owners (id),
  reference             text,
  note                  text,
  razorpay_order_id     text UNIQUE,
  razorpay_payment_id   text UNIQUE,   -- UNIQUE makes a repeated webhook harmless
  competition_id        bigint,        -- foreign key added in migration 003
  registrations_count   integer CHECK (registrations_count >= 0),
  paid_at               timestamptz,   -- for manual payments, the date the owner enters
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  -- A manual payment is recorded as paid, with a date and the owner who did it.
  CHECK (method <> 'manual' OR (status = 'paid' AND paid_at IS NOT NULL AND recorded_by_owner_id IS NOT NULL)),
  -- A Razorpay payment always has its Razorpay order.
  CHECK (method <> 'razorpay' OR razorpay_order_id IS NOT NULL)
);
CREATE INDEX payments_academy_idx ON payments (academy_id);
CREATE INDEX payments_paid_at_idx ON payments (paid_at);

-- What an academy bought. The price is copied here so later price edits
-- never change what an academy already pays (D-27).
CREATE TABLE subscriptions (
  id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  academy_id             bigint NOT NULL REFERENCES academies (id),
  package_id             bigint NOT NULL REFERENCES packages (id),
  payment_id             bigint REFERENCES payments (id),
  months                 smallint NOT NULL CHECK (months IN (1, 3, 6, 12)),  -- D-36
  price_per_month_paise  integer NOT NULL CHECK (price_per_month_paise >= 0),
  total_paise            integer NOT NULL CHECK (total_paise >= 0),
  starts_at              timestamptz NOT NULL,
  ends_at                timestamptz NOT NULL,
  status                 text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
  created_at             timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX subscriptions_academy_idx ON subscriptions (academy_id);

-- Many-to-many: a subscription can include several add-ons.
CREATE TABLE subscription_addons (
  subscription_id  bigint NOT NULL REFERENCES subscriptions (id),
  addon_id         bigint NOT NULL REFERENCES addons (id),
  price_paise      integer NOT NULL CHECK (price_paise >= 0),  -- locked at purchase
  PRIMARY KEY (subscription_id, addon_id)
);

-- Every limit change the owner makes, with the required reason. A log: never edited.
CREATE TABLE limit_overrides (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  academy_id  bigint NOT NULL REFERENCES academies (id),
  owner_id    uuid NOT NULL REFERENCES owners (id),
  field       text NOT NULL CHECK (field IN ('student_limit', 'assessments_per_month_limit', 'plan_ends_at')),
  old_value   text,
  new_value   text NOT NULL,
  reason      text NOT NULL CHECK (length(trim(reason)) > 0),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX limit_overrides_academy_idx ON limit_overrides (academy_id, created_at DESC);

-- Every reminder and message sent (M07). Failed sends retry 3 times (D-34).
CREATE TABLE notification_logs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  academy_id  bigint REFERENCES academies (id),
  trigger     text NOT NULL CHECK (trigger IN (
                'usage_80', 'usage_100', 'days_7', 'days_3', 'days_1', 'expired',
                'manual_whatsapp', 'login_details', 'competition_exam_details')),
  channel     text NOT NULL CHECK (channel IN ('whatsapp', 'email')),
  status      text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed')),
  tries       smallint NOT NULL DEFAULT 0 CHECK (tries BETWEEN 0 AND 3),
  -- Which plan period this reminder belongs to, e.g. "2026-12" or a plan end
  -- date. Lets M07 send each automatic reminder only once per period.
  period_key  text,
  error       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz
);
CREATE INDEX notification_logs_academy_idx ON notification_logs (academy_id, created_at DESC);
CREATE UNIQUE INDEX notification_logs_once_per_period
  ON notification_logs (academy_id, trigger, channel, period_key)
  WHERE period_key IS NOT NULL;

CREATE TRIGGER owners_updated_at BEFORE UPDATE ON owners
  FOR EACH ROW EXECUTE FUNCTION aos26.set_updated_at();
CREATE TRIGGER packages_updated_at BEFORE UPDATE ON packages
  FOR EACH ROW EXECUTE FUNCTION aos26.set_updated_at();
CREATE TRIGGER addons_updated_at BEFORE UPDATE ON addons
  FOR EACH ROW EXECUTE FUNCTION aos26.set_updated_at();
CREATE TRIGGER academies_updated_at BEFORE UPDATE ON academies
  FOR EACH ROW EXECUTE FUNCTION aos26.set_updated_at();
CREATE TRIGGER payments_updated_at BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION aos26.set_updated_at();
