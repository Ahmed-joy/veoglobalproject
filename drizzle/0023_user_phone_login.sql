ALTER TABLE users ADD COLUMN phone_number TEXT;
CREATE UNIQUE INDEX users_phone_number_unique ON users(phone_number);
