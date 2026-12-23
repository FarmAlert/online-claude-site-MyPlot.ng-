// Records WhatsApp clicks in Google Analytics, so we can tell how many
// enquiries come through WhatsApp once ads are running.
(function () {
  document.addEventListener("click", function (e) {
    var a = e.target.closest ? e.target.closest('a[href*="wa.me"]') : null;
    if (!a) return;
    if (window.gtag) gtag("event", "whatsapp_click", { link_url: a.href });
    if (window.fbq) fbq("track", "Contact");
  });
})();
