// Finds what a frame asks for to sign in. Returns a handle holding the elements.
(() => {
  const all = [];
  const visit = (root) => {
    for (const element of root.querySelectorAll("*")) {
      if (element.shadowRoot) visit(element.shadowRoot);
      if (["input", "button", "iframe"].includes(element.localName)) all.push(element);
    }
  };
  visit(document);
  const shown = (element) => {
    const box = element.getBoundingClientRect();
    return (
      box.width > 2 &&
      box.height > 2 &&
      element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    );
  };
  const inputs = all.filter(
    (element) =>
      element.localName === "input" && !element.disabled && !element.readOnly && shown(element),
  );
  const words = (element) =>
    [
      element.autocomplete,
      element.name,
      element.id,
      element.placeholder,
      element.getAttribute("aria-label"),
    ]
      .join(" ")
      .toLowerCase();
  const passwords = inputs.filter((element) => element.type === "password");
  // Two password fields, or one for a new password, is a sign-up or a change, not a sign-in.
  const password =
    passwords.length === 1 && passwords[0].autocomplete !== "new-password" ? passwords[0] : null;
  const typed = inputs.filter((element) => ["text", "email", "tel", ""].includes(element.type));
  const code =
    inputs.find(
      (element) =>
        element.autocomplete === "one-time-code" ||
        /\b(otp|totp|2fa|mfa)\b|one.?time|verification.?code|authenticator/.test(words(element)),
    ) ?? null;
  const names = typed.filter((element) => element !== code);
  const username =
    password === null
      ? passwords.length > 0
        ? null
        : (names.find(
            (element) =>
              /\busername\b|\bwebauthn\b/.test(element.autocomplete) ||
              /user|login|sign.?in|identifier|account/.test(words(element)) ||
              ((element.type === "email" || /e-?mail/.test(words(element))) &&
                /sign.?in|log.?in|auth|account/i.test(location.pathname + document.title)),
          ) ?? null)
      : (names
          .filter(
            (element) =>
              element.form === password.form &&
              element.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING,
          )
          .at(-1) ?? null);
  const challenge = all.some(
    (element) =>
      element.localName === "iframe" &&
      /recaptcha\/(api2|enterprise)\/bframe|hcaptcha\.com|challenges\.cloudflare\.com|arkoselabs/.test(
        element.src,
      ) &&
      shown(element) &&
      element.getBoundingClientRect().height > 40,
  );
  // Enter sends a real form. A button is needed only where the page wired up its own.
  const last = password ?? code ?? username;
  const form = last?.form ?? null;
  const sends = (element) => element.type === "submit" || element.type === "image";
  const scope = all.filter((element) => shown(element) && (form === null || element.form === form));
  const button =
    last === null || (form !== null && scope.some(sends))
      ? null
      : (scope.find(
          (element) =>
            element.localName === "button" &&
            /^(log ?in|sign ?in|continue|next|submit|(verify|confirm|submit)( code)?)$/i.test(
              (element.textContent ?? "").trim(),
            ),
        ) ?? null);
  return { username, password, code: password === null ? code : null, challenge, button };
})();
