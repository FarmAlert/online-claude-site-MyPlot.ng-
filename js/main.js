// MyPlot by 7Ai — shared site behavior
// Form submissions go directly to Supabase. Each form declares which table
// it writes to via data-supabase-table="...". See myplot_schema.sql.
//
// The anon key below is safe to expose publicly. Row Level Security on the
// database allows INSERT only for anonymous visitors, never SELECT, so
// nobody can read submissions back through this key. Once a referrer logs
// in, MyPlotAuth.authedFetch below uses THEIR OWN session token instead of
// this key, which is what lets them see their own dashboard data under the
// "authenticated" RLS policies, and nothing belonging to anyone else.

var SUPABASE_URL = "https://krxsfjzcvhvatplrttmf.supabase.co";
var SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtyeHNmanpjdmh2YXRwbHJ0dG1mIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkwNjk1MjMsImV4cCI6MjEwNDY0NTUyM30.H_rojfXJhOJHrMrL6vbr46meh27kpeoqE-7N5mSQGts";

// Shared auth helpers, used by the Refer & Earn signup form here, and by
// the login and dashboard pages in their own page scripts. Session is kept
// in localStorage so it survives navigating from login to the dashboard.
window.MyPlotAuth = {
  signUp: function (email, password, metadata) {
    return fetch(SUPABASE_URL + "/auth/v1/signup", {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email: email, password: password, data: metadata || {} }),
    }).then(function (response) {
      return response.json().then(function (body) {
        if (!response.ok) throw body;
        return body;
      });
    });
  },

  signIn: function (email, password) {
    return fetch(SUPABASE_URL + "/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email: email, password: password }),
    }).then(function (response) {
      return response.json().then(function (body) {
        if (!response.ok) throw body;
        localStorage.setItem("myplot_session", JSON.stringify(body));
        return body;
      });
    });
  },

  // Confirms a signup with the 6-digit code from the email, rather than a
  // link. Keeps people on myplot.ng instead of sending them to a
  // supabase.co address they have no reason to trust.
  confirmSignup: function (email, token) {
    return fetch(SUPABASE_URL + "/auth/v1/verify", {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ type: "signup", email: email, token: token }),
    }).then(function (response) {
      return response.json().then(function (body) {
        if (!response.ok) throw body;
        localStorage.setItem("myplot_session", JSON.stringify(body));
        return body;
      });
    });
  },

  // Creates the referrers row the first time someone gets in, using the
  // name, phone and bank details carried as auth metadata since signup.
  // Shared by the login page and the confirm page, so whichever one they
  // reach first does the same thing.
  ensureReferrerProfile: function (session) {
    var self = this;
    return self.authedFetch("/rest/v1/referrers?select=id", { method: "GET" })
      .then(function (rows) {
        if (rows && rows.length > 0) return;
        var meta = session.user.user_metadata || {};
        return self.authedFetch("/rest/v1/referrers", {
          method: "POST",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({
            user_id: session.user.id,
            name: meta.name || "",
            phone: meta.phone || "",
            email: session.user.email,
            bank_account_name: meta.bank_account_name || null,
            bank_account_number: meta.bank_account_number || null,
            bank_name: meta.bank_name || null,
          }),
        });
      });
  },

  getSession: function () {
    var raw = localStorage.getItem("myplot_session");
    return raw ? JSON.parse(raw) : null;
  },

  signOut: function () {
    localStorage.removeItem("myplot_session");
  },

  // Authenticated request to the REST API using the logged-in referrer's
  // own token, so Row Level Security applies their "authenticated" access,
  // their own profile, their own referred inquiries, nothing else.
  authedFetch: function (path, options) {
    var session = this.getSession();
    if (!session) return Promise.reject({ message: "Not logged in" });
    options = options || {};
    options.headers = options.headers || {};
    options.headers.apikey = SUPABASE_ANON_KEY;
    options.headers.Authorization = "Bearer " + session.access_token;
    options.headers["Content-Type"] = "application/json";
    return fetch(SUPABASE_URL + path, options).then(function (response) {
      if (response.status === 204) return null;
      return response.json().then(function (body) {
        if (!response.ok) throw body;
        return body;
      });
    });
  },
};

// Shows a success or error message and scrolls it into view. Used
// everywhere a form shows a result, so the message is never missed on a
// long form where the submit button sits far from the top of the page.
// Centralised here on purpose: this exact fix has been dropped three times
// across three separate builds because it lived as separate inline calls
// scattered through the file. One shared function is much harder to lose.
function showMessage(el) {
  if (!el) return;
  el.style.display = "block";
  el.scrollIntoView({ behavior: "smooth", block: "center" });
}

// ---- Fix 5b: lead and WhatsApp event tracking ----
// Fires into Google Analytics 4 (gtag) and the Meta Pixel (fbq) when either
// is present on the page. Both calls are guarded, so nothing breaks before
// the GA4 measurement ID and Pixel code are added.
// Kept here rather than pasted into every page: main.js already loads on
// every page, and a scattered copy is exactly how the scroll fix got lost
// three times.
function mpTrackLead(formName) {
  if (window.gtag) gtag("event", "generate_lead", { form: formName });
  if (window.fbq) fbq("track", "Lead");
}

// Which form name to report for each Supabase table.
var MP_FORM_NAMES = {
  check_requests: "check",
  sell_submissions: "sell",
  buy_inquiries: "buy",
  fraud_reports: "report",
  referrers: "refer",
};

// Count WhatsApp clicks, anywhere on any page.
document.addEventListener("click", function (e) {
  var a = e.target.closest('a[href*="wa.me"]');
  if (!a) return;
  if (window.gtag) gtag("event", "whatsapp_click", { link_url: a.href });
  if (window.fbq) fbq("track", "Contact");
});

document.addEventListener("DOMContentLoaded", function () {

  // ---- Referrer signup (Refer & Earn page) ----
  // This is a real account, not a simple table row, so it is handled
  // separately from the generic data-supabase-table forms below: create
  // the Supabase Auth account first, carrying name/phone/payout details as
  // user metadata, then the login page creates the linked referrers row
  // (with its auto-generated code) the first time this person logs in.
  var signupForm = document.querySelector("form[data-referrer-signup]");
  if (signupForm) {
    var suSuccess = signupForm.querySelector(".form-success");
    var suError = signupForm.querySelector(".form-error");
    var suSubmit = signupForm.querySelector(".form-submit");
    var suDefaultError = suError ? suError.textContent : "";

    signupForm.addEventListener("submit", function (e) {
      e.preventDefault();

      var name = signupForm.querySelector('[name="name"]').value.trim();
      var phone = signupForm.querySelector('[name="phone"]').value.trim();
      var email = signupForm.querySelector('[name="email"]').value.trim();
      var password = signupForm.querySelector('[name="password"]').value;
      var passwordConfirm = signupForm.querySelector('[name="password_confirm"]').value;
      var bankAccountName = signupForm.querySelector('[name="bank_account_name"]').value.trim();
      var bankAccountNumber = signupForm.querySelector('[name="bank_account_number"]').value.trim();
      var bankName = signupForm.querySelector('[name="bank_name"]').value.trim();

      if (suSuccess) suSuccess.style.display = "none";
      if (suError) {
        suError.style.display = "none";
        suError.textContent = suDefaultError;
      }

      if (password !== passwordConfirm) {
        if (suError) {
          suError.textContent = "Passwords do not match.";
          showMessage(suError);
        }
        return;
      }
      if (password.length < 8) {
        if (suError) {
          suError.textContent = "Password must be at least 8 characters.";
          showMessage(suError);
        }
        return;
      }

      var originalLabel = suSubmit ? suSubmit.textContent : "";
      if (suSubmit) {
        suSubmit.disabled = true;
        suSubmit.textContent = "Creating account...";
      }

      window.MyPlotAuth.signUp(email, password, {
        name: name,
        phone: phone,
        bank_account_name: bankAccountName || null,
        bank_account_number: bankAccountNumber || null,
        bank_name: bankName || null,
      })
        .then(function (result) {
          // Supabase deliberately returns a normal success response when the
          // email is already registered, rather than an error, so that an
          // attacker cannot discover which emails are registered by probing
          // signup. The tell is an empty identities array on the returned
          // user. Treat that case as a failure, not a success.
          // The signup endpoint returns the user object at the top level,
          // while the token endpoint wraps it in .user, so accept either
          // shape rather than assuming one of them.
          var signedUpUser = (result && result.user) || result;
          var alreadyRegistered =
            signedUpUser && Array.isArray(signedUpUser.identities) && signedUpUser.identities.length === 0;

          if (alreadyRegistered) {
            if (suError) {
              suError.textContent = "An account with that email already exists. Please log in instead.";
              showMessage(suError);
            }
            return;
          }

          // Carry the email over to the confirm page so they do not have to
          // retype it alongside the code.
          var confirmLink = suSuccess ? suSuccess.querySelector(".mp-confirm-link") : null;
          if (confirmLink) {
            confirmLink.href = "../confirm/index.html?email=" + encodeURIComponent(email);
          }

          signupForm.reset();
          mpTrackLead("refer");
          if (suSuccess) showMessage(suSuccess);
        })
        .catch(function (err) {
          var message = suDefaultError;
          if (err && err.msg && /already registered/i.test(err.msg)) {
            message = "An account already exists with that email. Try logging in instead.";
          }
          if (suError) {
            suError.textContent = message;
            showMessage(suError);
          }
        })
        .finally(function () {
          if (suSubmit) {
            suSubmit.disabled = false;
            suSubmit.textContent = originalLabel;
          }
        });
    });
  }

  // Build a JSON object from a form, matching the column names in Supabase.
  // - checkboxes become true/false
  // - unchecked radios are skipped, the checked one supplies the value
  // - empty text fields become null, not empty strings
  // - form_source is a display-only hidden field, not a column, so it is dropped
  // - referral codes are upper-cased so "john2026" and "JOHN2026" are the same code
  function buildPayload(form) {
    var data = {};
    var elements = form.elements;

    for (var i = 0; i < elements.length; i++) {
      var el = elements[i];

      if (!el.name) continue;
      if (el.name === "form_source") continue;
      if (el.type === "submit" || el.type === "button") continue;

      if (el.type === "checkbox") {
        data[el.name] = el.checked;
      } else if (el.type === "radio") {
        if (el.checked) data[el.name] = el.value;
      } else {
        var value = el.value.trim();
        data[el.name] = value === "" ? null : value;
      }
    }

    if (data.referral_code) {
      data.referral_code = data.referral_code.toUpperCase();
    }

    return data;
  }

  // After a successful submit the form resets, so any conditionally shown
  // field needs to go back to its default hidden state.
  function resetConditionalFields(form) {
    var estateField = form.querySelector("#estate-count-field");
    if (estateField) estateField.style.display = "none";
  }

  var forms = document.querySelectorAll("form[data-myplot-form][data-supabase-table]");

  forms.forEach(function (form) {
    // On most pages the success and error divs sit just above the <form>
    // rather than inside it, so a plain form.querySelector finds nothing.
    // Look inside the form first, then fall back to the surrounding card.
    var card = form.closest(".form-card") || form.parentElement;
    function findMsg(cls) {
      return form.querySelector(cls) || (card ? card.querySelector(cls) : null);
    }

    var successEl = findMsg(".form-success");
    var errorEl = findMsg(".form-error");
    var submitBtn = form.querySelector(".form-submit");
    var defaultError = errorEl ? errorEl.textContent : "";

    form.addEventListener("submit", function (e) {
      e.preventDefault();

      var table = form.getAttribute("data-supabase-table");
      if (!table) {
        if (errorEl) {
          errorEl.textContent = defaultError;
          showMessage(errorEl);
        }
        return;
      }

      if (successEl) successEl.style.display = "none";
      if (errorEl) {
        errorEl.style.display = "none";
        errorEl.textContent = defaultError;
      }

      var originalLabel = submitBtn ? submitBtn.textContent : "";
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Sending...";
      }

      fetch(SUPABASE_URL + "/rest/v1/" + table, {
        method: "POST",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: "Bearer " + SUPABASE_ANON_KEY,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify(buildPayload(form)),
      })
        .then(function (response) {
          if (response.ok) {
            form.reset();
            resetConditionalFields(form);
            mpTrackLead(MP_FORM_NAMES[table] || table);
            if (successEl) showMessage(successEl);
            return null;
          }
          return response.json().then(function (body) {
            throw body;
          });
        })
        .catch(function (err) {
          var message = defaultError;

          if (err && err.code === "23505") {
            message = "That referral code is already taken. Please choose a different one.";
          } else if (err && err.code === "23503") {
            message = "That referral code was not recognised. Please check it, or leave the field blank.";
          }

          if (errorEl) {
            errorEl.textContent = message;
            showMessage(errorEl);
          }
        })
        .finally(function () {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = originalLabel;
          }
        });
    });
  });

  // SellMyPlot: toggle the "number of plots" field depending on listing type
  var listingTypeRadios = document.querySelectorAll('input[name="listing_type"]');
  var estateField = document.getElementById("estate-count-field");
  if (listingTypeRadios.length && estateField) {
    listingTypeRadios.forEach(function (radio) {
      radio.addEventListener("change", function () {
        estateField.style.display = radio.value === "estate" && radio.checked ? "block" : "none";
      });
    });
  }

  // Show/hide toggle for any password field, used on signup, login, and
  // the admin login. Each toggle button declares which input it controls
  // via data-for="input-id".
  document.querySelectorAll(".password-toggle").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var input = document.getElementById(btn.getAttribute("data-for"));
      if (!input) return;
      var showing = input.type === "text";
      input.type = showing ? "password" : "text";
      btn.textContent = showing ? "Show" : "Hide";
      btn.setAttribute("aria-label", showing ? "Show password" : "Hide password");
    });
  });
});
