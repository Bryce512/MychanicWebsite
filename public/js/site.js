(function () {
  var site = window.MYCHANIC_SITE || {};
  var email = site.supportEmail || "getmychanic@gmail.com";

  document.querySelectorAll("[data-store]").forEach(function (link) {
    var key = link.getAttribute("data-store");
    var url = key === "ios" ? site.iosUrl : site.androidUrl;
    if (url) link.setAttribute("href", url);
  });

  document.querySelectorAll("[data-email]").forEach(function (node) {
    if (node.tagName === "A") {
      node.setAttribute("href", "mailto:" + email);
      if (!node.textContent.trim()) node.textContent = email;
    } else {
      node.textContent = email;
    }
  });

  var year = document.querySelector("[data-year]");
  if (year) year.textContent = String(new Date().getFullYear());

  var toggle = document.querySelector(".navbar-toggler");
  var menu = document.getElementById("navbarResponsive");
  if (toggle && menu) {
    var setOpen = function (open) {
      menu.classList.toggle("show", open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    };
    toggle.addEventListener("click", function () {
      setOpen(!menu.classList.contains("show"));
    });
    menu.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        setOpen(false);
      });
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") setOpen(false);
    });
  }

  var nav = document.getElementById("mainNav");
  if (nav) {
    var shade = function () {
      nav.classList.toggle("shadow", window.scrollY > 8);
    };
    shade();
    window.addEventListener("scroll", shade, { passive: true });
  }

  var price = site.scannerPriceUsd;
  var hasPrice = typeof price === "number" && price > 0;
  document.querySelectorAll("[data-price]").forEach(function (node) {
    node.textContent = hasPrice ? formatMoney(price) : "Price shown at checkout";
  });

  if ("serviceWorker" in navigator) {
    var registerWorker = function () {
      navigator.serviceWorker.register("/sw.js").catch(function () {});
    };
    if (document.readyState === "complete") registerWorker();
    else window.addEventListener("load", registerWorker);
  }

  var form = document.getElementById("order-form");
  if (!form) return;

  var qty = form.querySelector("[name='quantity']");
  var total = document.getElementById("order-total");
  function refreshTotal() {
    if (!total) return;
    if (!hasPrice) {
      total.textContent = "You'll see the total before you pay.";
      return;
    }
    var count = Math.max(1, Number(qty && qty.value) || 1);
    total.textContent = formatMoney(price * count) + " for " + count + " before shipping and tax";
  }
  if (qty) qty.addEventListener("input", refreshTotal);
  refreshTotal();

  var params = new URLSearchParams(window.location.search);
  if (params.get("order") === "paid") {
    showResult(
      "Payment page finished",
      "If the charge went through, the receipt is in your email. We'll ship to the address on the order."
    );
  } else if (params.get("order") === "cancelled") {
    showResult("Checkout closed", "No card was charged. Come back whenever you're ready.");
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (!form.reportValidity()) return;

    var data = new FormData(form);
    var count = Math.max(1, Number(data.get("quantity")) || 1);
    var order = {
      name: data.get("name"),
      email: data.get("email"),
      phone: data.get("phone"),
      quantity: count,
      street: data.get("street"),
      city: data.get("city"),
      region: data.get("region"),
      postal: data.get("postal"),
      country: data.get("country"),
      notes: data.get("notes") || "",
    };
    var button = form.querySelector("[type='submit']");
    if (button) button.disabled = true;

    fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(order),
    })
      .then(function (response) {
        return response.json().then(function (payload) {
          return { ok: response.ok, payload: payload };
        });
      })
      .then(function (result) {
        if (result.ok && result.payload.url) {
          window.location.href = result.payload.url;
          return;
        }
        showEmailFallback(
          (result.payload && result.payload.error) || "Checkout didn't start.",
          order,
          count
        );
      })
      .catch(function () {
        showEmailFallback("Checkout didn't start.", order, count);
      })
      .then(function () {
        if (button) button.disabled = false;
      });
  });

  function showEmailFallback(message, order, count) {
    var lines = [
      "Mychanic scanner order",
      "",
      "Name: " + order.name,
      "Email: " + order.email,
      "Phone: " + order.phone,
      "Quantity: " + count,
      hasPrice ? "Listed total: " + formatMoney(price * count) : "Price: please confirm",
      "",
      "Ship to:",
      order.street,
      order.city + ", " + order.region + " " + order.postal,
      order.country,
      "",
      "Notes: " + (order.notes || "None"),
    ];
    var href =
      "mailto:" +
      email +
      "?subject=" +
      encodeURIComponent("Mychanic scanner order") +
      "&body=" +
      encodeURIComponent(lines.join("\n"));
    var result = showResult(message, "Nothing was charged. Email the order and we'll send payment details.");
    if (!result) return;
    var link = document.createElement("a");
    link.className = "btn btn-yellow rounded-pill px-4";
    link.href = href;
    link.textContent = "Email this order";
    result.appendChild(link);
  }

  function showResult(title, message) {
    var result = document.getElementById("order-result");
    if (!result) return null;
    result.hidden = false;
    result.innerHTML = "";
    var heading = document.createElement("h3");
    heading.textContent = title;
    var copy = document.createElement("p");
    copy.textContent = message;
    result.appendChild(heading);
    result.appendChild(copy);
    result.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return result;
  }

  function formatMoney(amount) {
    return amount.toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
    });
  }
})();
