declare module "*.css";

// Google reCAPTCHA v2 (explicit render), used by the Qiwa login widget
// in App.tsx. The widget is loaded from google.com/recaptcha/api.js and
// rendered with Qiwa's sitekey; the operator solves it manually and the
// token is sent to Qiwa's own API as recaptcha_response.
interface Grecaptcha {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      callback?: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    },
  ) => number;
  reset: (widgetId?: number) => void;
  getResponse: (widgetId?: number) => string;
}

interface Window {
  grecaptcha?: Grecaptcha;
}
