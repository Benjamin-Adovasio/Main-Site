(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const form = byId("contact-form");
  const note = byId("form-note");
  const ref = params.get("ref");
  let campaign = "";

  function field(tag, attrs, text) {
    return Object.assign(document.createElement(tag), attrs, text ? { textContent: text } : {});
  }

  function addServerFields(fields) {
    const grid = document.querySelector(".spec-grid");
    for (const [name, [label, kind]] of Object.entries(fields)) {
      const id = "spec-" + name;
      const row = field("div", { className: "field" });
      const control = Array.isArray(kind) ? field("select", { id, name })
        : kind === "textarea" ? field("textarea", { id, name, maxLength: 1200, rows: 3 })
        : field("input", { id, name, type: kind, maxLength: 140 });
      if (Array.isArray(kind)) kind.forEach(value => control.add(new Option(value, value)));
      if (kind === "number") {
        Object.assign(control, { min: 1, step: 1, inputMode: "numeric" });
        control.addEventListener("change", () => {
          if (control.value && control.validity.valid) control.value = String(control.valueAsNumber);
        });
      }
      row.append(field("label", { htmlFor: id }, label), control);
      grid.append(row);
    }
  }

  function populate({ services, applications, serverFields, cloudUrl }) {
    const select = byId("service");
    const requested = params.getAll("app").map(value => value.toLowerCase());
    select.replaceChildren();
    for (const [value, [label]] of Object.entries(services)) select.add(new Option(label, value));
    const aliases = new Map([["biz", "business"], ["residential", "home"]]);
    const specified = ["service", "type", "path"]
      .map(key => (params.get(key) || "").trim().toLowerCase().replace(/^\/+|\/+$/g, ""))
      .map(key => aliases.get(key) || key)
      .find(key => Object.hasOwn(services, key));
    const legacy = new Map([["#contact-type-business", "business"], ["#contact-type-residential", "home"]]);
    select.value = specified || legacy.get(location.hash) || (requested.length ? "apps" : campaign) || "general";
    if (legacy.has(location.hash)) select.focus();

    for (const name of [...applications.map(app => app.name), "other"]) {
      const label = field("label", {});
      const control = field("input", {
        name: "app", value: name, type: "checkbox", checked: requested.includes(name.toLowerCase())
      });
      if (name === "other") control.id = "other-choice";
      label.append(control, name === "other" ? "Other app" : name);
      byId("app-choices").append(label);
    }
    const draft = params.get("draft");
    if (select.value === "vps" && draft) {
      try {
        const values = JSON.parse(sessionStorage.getItem("server-" + draft));
        if (!values) throw new Error("Missing draft");
        for (const name of Object.keys(serverFields)) byId("spec-" + name).value = values[name] || "";
      } catch {
        note.textContent = "Your server draft is unavailable in this tab. Please review the specifications before sending.";
      }
    }

    function update() {
      const value = select.value;
      const cloud = byId("cloud-inquiry");
      cloud.hidden = !["cloud", "hosting", "apps", "vps", "docker"].includes(value);
      if (!cloud.hidden) cloud.href = cloudUrl(value);
      byId("prompt").textContent = services[value][1];
      byId("preview-note").hidden = !["apps", "vps", "docker"].includes(value);
      for (const [id, target] of [["app-fields", "apps"], ["spec-fields", "vps"]]) {
        const group = byId(id);
        group.hidden = group.disabled = value !== target;
      }
      const other = value === "apps" && byId("other-choice").checked;
      byId("custom-field").hidden = byId("custom-app").disabled = !other;
      byId("custom-app").required = other;
    }
    select.addEventListener("change", update);
    byId("other-choice").addEventListener("change", update);
    update();
  }

  function setupContact() {
    const button = form.querySelector("button");
    const phone = byId("contact-phone");
    const preference = byId("contact-preference");
    const email = byId("contact-email");
    function validate() {
      if (note.dataset.state === "validation") note.textContent = "";
      phone.required = preference.value === "Phone";
      byId("optional").hidden = phone.required;
      phone.setCustomValidity(phone.value && (!/^[+0-9(). -]+$/.test(phone.value)
        || phone.value.replace(/\D/g, "").length < 7) ? "Enter a phone number with an area code." : "");
      for (const input of form.querySelectorAll("textarea[required], input[required]:not([type=tel])")) {
        input.setCustomValidity(input.value.trim() ? "" : "Please complete this field.");
      }
      if (email.value && !/^[^@\s]+@[^@\s]+\.[a-z]{2,63}$/i.test(email.value)) {
        email.setCustomValidity("Enter a complete email address, such as name@example.com.");
      }
    }
    form.addEventListener("input", validate);
    form.addEventListener("change", validate);
    form.addEventListener("invalid", () => {
      note.textContent = "Check the highlighted field before sending.";
      note.dataset.state = "validation";
    }, true);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      validate();
      if (button.disabled || !form.reportValidity()) return;
      const data = new FormData(form);
      const body = Object.fromEntries(data);
      body.app = data.getAll("app");
      if (campaign) body.ref = ref;
      button.disabled = true;
      note.dataset.state = "pending";
      note.textContent = "Sending your inquiry\u2026";
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);
      try {
        const response = await fetch("/api/inquiry", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body), redirect: "error", signal: controller.signal
        });
        if (!response.ok || (await response.json()).accepted !== true) {
          throw new Error(String(response.status));
        }
        if (params.has("draft")) {
          try { sessionStorage.removeItem("server-" + params.get("draft")); } catch {}
        }
        form.replaceChildren(note);
        note.dataset.state = "success";
        note.textContent = "Thank you. Our mail server accepted your inquiry. We\u2019ll follow up using your contact details.";
      } catch (error) {
        button.disabled = false;
        note.dataset.state = "error";
        if (error.message === "429") {
          note.textContent = "Too many requests. Please try later or email info@adovasio.com.";
        } else if (error.message === "400") {
          note.textContent = "Please check your contact details and project requirements. We couldn\u2019t accept this inquiry.";
        } else {
          note.textContent = "We couldn\u2019t confirm delivery. Your answers are still here. Please retry or email info@adovasio.com.";
        }
      } finally {
        clearTimeout(timeout);
        note.focus();
      }
    });
  }

  if (!form) return;
  setupContact();
  window.serviceCatalog.then(catalog => {
    if (ref && Object.hasOwn(catalog.campaigns, ref)) campaign = catalog.campaigns[ref];
    addServerFields(catalog.serverFields);
    populate(catalog);
  }).catch(() => {
    note.textContent = "Service options couldn\u2019t load. Please describe what you need in a general inquiry or email info@adovasio.com.";
  });
})();
