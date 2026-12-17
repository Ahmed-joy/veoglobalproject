// Standalone replacement for the Muse `@hatch/space-sdk/fields` macro.
//
// The original macro read the zod request schemas in `server/src/actions.ts`
// and generated plain HTML input props (`name`, `minLength`, `maxLength`,
// `required`) for each form field. The values below are copied from those
// same zod constraints, so the browser-side validation is identical. The
// real validation still happens server-side in the action handlers.
//
// Number fields only carry `name` + `required`: the components keep them as
// strings and parse them themselves (with `inputMode="numeric"`).

type FieldProps = {
  name: string;
  minLength?: number;
  maxLength?: number;
  required?: boolean;
};

const text = (
  name: string,
  minLength?: number,
  maxLength?: number,
): FieldProps => ({ name, minLength, maxLength, required: true });

const num = (name: string): FieldProps => ({ name, required: true });

export const FIELDS = {
  register: {
    name: text("name", 2, 60),
    phoneNumber: text("phoneNumber", 8, 20),
    password: text("password", 6, 72),
  },
  login: {
    identifier: text("identifier", 1, 30),
    password: text("password", 1, 72),
  },
  recoverAdminPassword: {
    identifier: text("identifier", 1, 30),
    recoverySecret: text("recoverySecret", 32, 256),
    newPassword: text("newPassword", 6, 72),
  },
  changePassword: {
    currentPassword: text("currentPassword", 1, 72),
    newPassword: text("newPassword", 6, 72),
  },
  addNotice: { text: text("text", 3, 300) },
  addCenter: {
    name: text("name", 2, 80),
    city: text("city", undefined, 40),
    address: text("address", undefined, 160),
  },
  addPrice: {
    service: text("service", 2, 80),
    price: num("price"),
    note: text("note", undefined, 120),
  },
  addTutorial: {
    title: text("title", 2, 120),
    body: text("body", undefined, 2000),
    link: text("link", undefined, 300),
  },
  createEntry: {
    candidateName: text("candidateName", 2, 80),
    passportNo: text("passportNo", 4, 20),
    occupation: text("occupation", undefined, 60),
    center: text("center", undefined, 80),
    phone: text("phone", undefined, 20),
  },
  createRegistration: {
    candidateName: text("candidateName", 2, 80),
    passportNo: text("passportNo", 4, 20),
    nationality: text("nationality", 2, 40),
    occupation: text("occupation", undefined, 60),
  },
  registrationDetails: {
    passport: text("passport", 4, 20),
    givenName: text("givenName", undefined, 40),
    surname: text("surname", undefined, 40),
    dob: text("dob", undefined, 10),
    passportExpiry: text("passportExpiry", undefined, 10),
    nid: text("nid", undefined, 20),
    mobile: text("mobile", undefined, 20),
    phone: text("phone", undefined, 20),
    education: text("education", undefined, 80),
    residence: text("residence", undefined, 40),
    email: text("email", undefined, 120),
  },
  createPaymentRequest: {
    amount: num("amount"),
    txnId: text("txnId", undefined, 40),
    note: text("note", undefined, 160),
  },
  addWork: {
    title: text("title", 2, 80),
    center: text("center", undefined, 80),
    rate: num("rate"),
    slots: num("slots"),
  },
  addCard: {
    label: text("label", 2, 40),
    cardNumber: text("cardNumber", 12, 19),
  },
  createStaffUser: {
    name: text("name", 2, 60),
    phoneNumber: text("phoneNumber", 8, 20),
    password: text("password", 6, 72),
    rate: num("rate"),
  },
  updateUser: {
    name: text("name", 2, 60),
    rate: num("rate"),
    loanBalance: num("loanBalance"),
  },
  adjustBalance: {
    amount: num("amount"),
    note: text("note", undefined, 160),
  },
  resetUserPassword: { newPassword: text("newPassword", 6, 72) },
  saveSettings: {
    dakboxApiUrl: text("dakboxApiUrl", undefined, 200),
    dakboxApiKey: text("dakboxApiKey", undefined, 200),
  },
} as const;
