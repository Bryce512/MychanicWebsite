/**
 * Local preview and checkout server for the static site.
 * Serves website/ and two JSON routes: mechanic pins and scanner checkout.
 *
 * Card checkout uses Stripe when STRIPE_SECRET_KEY is set, otherwise Square
 * when SQUARE_ACCESS_TOKEN and SQUARE_LOCATION_ID are set. The app's Square
 * application id cannot create a charge by itself.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { AREAS, mechanicsInArea } = require("./lib/areas");

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8765;
const HOST = "127.0.0.1";

loadEnv(path.join(ROOT, ".env"));
loadEnv(path.join(ROOT, "..", ".env"));

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, "utf8");
  text.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) return;
    const eq = trimmed.indexOf("=");
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith("'") && value.endsWith("'")) ||
      (value.startsWith('"') && value.endsWith('"'))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] == null) process.env[key] = value;
  });
}

function readPrice() {
  const config = fs.readFileSync(path.join(ROOT, "config.js"), "utf8");
  const match = config.match(/scannerPriceUsd:\s*([0-9]+(?:\.[0-9]+)?|null)/);
  if (!match || match[1] === "null") return null;
  const price = Number(match[1]);
  return Number.isFinite(price) && price > 0 ? price : null;
}

function checkoutConfig() {
  const priceUsd = readPrice();
  const stripe = Boolean(process.env.STRIPE_SECRET_KEY);
  const square = Boolean(
    process.env.SQUARE_ACCESS_TOKEN && process.env.SQUARE_LOCATION_ID,
  );
  let provider = null;
  if (stripe) provider = "stripe";
  else if (square) provider = "square";
  return {
    enabled: Boolean(provider && priceUsd),
    provider,
    priceUsd,
    needsPrice: !priceUsd,
    needsKeys: !provider,
  };
}

function readMechanics() {
  const file = path.join(ROOT, "data", "mechanics.json");
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function send(res, status, body, type) {
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": type || "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => {
      chunks.push(chunk);
      if (chunks.reduce((sum, item) => sum + item.length, 0) > 100000) {
        reject(new Error("too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function formBody(fields) {
  const params = new URLSearchParams();
  Object.keys(fields).forEach((key) => {
    if (fields[key] != null && fields[key] !== "") params.append(key, String(fields[key]));
  });
  return params.toString();
}

async function stripeCheckout(order, origin) {
  const price = readPrice();
  const amount = Math.round(price * 100);
  const country = /^us$/i.test(order.country) || /united states/i.test(order.country)
    ? "US"
    : String(order.country || "US").slice(0, 2).toUpperCase();
  const body = formBody({
    mode: "payment",
    success_url: origin + "/scanner?order=paid&session_id={CHECKOUT_SESSION_ID}",
    cancel_url: origin + "/scanner?order=cancelled",
    customer_email: order.email,
    "line_items[0][quantity]": order.quantity,
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": amount,
    "line_items[0][price_data][product_data][name]": "Mychanic scanner",
    "line_items[0][price_data][product_data][description]": "Plug-in scanner for the Mychanic app",
    "payment_intent_data[shipping][name]": order.name,
    "payment_intent_data[shipping][phone]": order.phone,
    "payment_intent_data[shipping][address][line1]": order.street,
    "payment_intent_data[shipping][address][city]": order.city,
    "payment_intent_data[shipping][address][state]": order.region,
    "payment_intent_data[shipping][address][postal_code]": order.postal,
    "payment_intent_data[shipping][address][country]": country,
    "metadata[phone]": order.phone,
    "metadata[notes]": order.notes || "",
  });
  const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.STRIPE_SECRET_KEY,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const payload = await response.json();
  if (!response.ok) {
    const message = payload && payload.error && payload.error.message
      ? payload.error.message
      : "Stripe couldn't start checkout.";
    throw new Error(message);
  }
  return payload.url;
}

async function squareCheckout(order, origin) {
  const price = readPrice();
  const sandbox = String(process.env.SQUARE_ENV || "production").toLowerCase() !== "production"
    ? "https://connect.squareupsandbox.com"
    : "https://connect.squareup.com";
  const response = await fetch(sandbox + "/v2/online-checkout/payment-links", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.SQUARE_ACCESS_TOKEN,
      "Content-Type": "application/json",
      "Square-Version": "2024-12-18",
    },
    body: JSON.stringify({
      idempotency_key: crypto.randomUUID(),
      description: "Mychanic scanner",
      checkout_options: {
        redirect_url: origin + "/scanner?order=paid",
        ask_for_shipping_address: false,
      },
      pre_populated_data: {
        buyer_email: order.email,
        buyer_phone_number: order.phone,
      },
      order: {
        location_id: process.env.SQUARE_LOCATION_ID,
        line_items: [
          {
            name: "Mychanic scanner",
            quantity: String(order.quantity),
            base_price_money: {
              amount: Math.round(price * 100),
              currency: "USD",
            },
            note: order.notes || undefined,
          },
        ],
        fulfillments: [
          {
            type: "SHIPMENT",
            shipment_details: {
              recipient: {
                display_name: order.name,
                email_address: order.email,
                phone_number: order.phone,
                address: {
                  address_line_1: order.street,
                  locality: order.city,
                  administrative_district_level_1: order.region,
                  postal_code: order.postal,
                  country: "US",
                },
              },
            },
          },
        ],
      },
    }),
  });
  const payload = await response.json();
  if (!response.ok) {
    const detail = payload && payload.errors && payload.errors[0] && payload.errors[0].detail;
    throw new Error(detail || "Square couldn't start checkout.");
  }
  const link = payload.payment_link || {};
  return link.long_url || link.url;
}

function orderFrom(body) {
  const quantity = Math.max(1, Math.min(10, Number(body.quantity) || 1));
  const order = {
    name: String(body.name || "").trim().slice(0, 80),
    email: String(body.email || "").trim().slice(0, 120),
    phone: String(body.phone || "").trim().slice(0, 40),
    quantity,
    street: String(body.street || "").trim().slice(0, 120),
    city: String(body.city || "").trim().slice(0, 80),
    region: String(body.region || "").trim().slice(0, 40),
    postal: String(body.postal || "").trim().slice(0, 20),
    country: String(body.country || "United States").trim().slice(0, 40),
    notes: String(body.notes || "").trim().slice(0, 500),
  };
  if (!order.name || !order.email.includes("@") || !order.phone) {
    throw new Error("Name, email, and phone are required.");
  }
  if (!order.street || !order.city || !order.region || !order.postal) {
    throw new Error("A shipping address is required.");
  }
  return order;
}

function safeFile(urlPath) {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  let requested = decoded === "/" ? "/index.html" : decoded;
  if (requested.length > 1 && requested.endsWith("/")) {
    requested = requested.slice(0, -1);
  }
  let file = path.normalize(path.join(ROOT, requested));
  if (!file.startsWith(ROOT)) return null;
  if (path.basename(file).startsWith(".env")) return null;
  if (
    fs.existsSync(file) &&
    fs.statSync(file).isFile()
  ) {
    return file;
  }
  // Firebase-style clean URLs: /mechanics -> mechanics.html
  if (!path.extname(requested)) {
    const withHtml = path.normalize(path.join(ROOT, requested + ".html"));
    if (withHtml.startsWith(ROOT) && fs.existsSync(withHtml)) return withHtml;
  }
  return file;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://" + HOST);
  try {
    if (req.method === "GET" && url.pathname === "/api/mechanics") {
      const area = url.searchParams.get("area") || "";
      if (!AREAS[area]) {
        send(res, 400, { error: "Unknown area." });
        return;
      }
      send(res, 200, {
        area,
        center: {
          latitude: AREAS[area].latitude,
          longitude: AREAS[area].longitude,
        },
        mechanics: mechanicsInArea(readMechanics(), area),
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/checkout") {
      send(res, 200, checkoutConfig());
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/checkout") {
      const config = checkoutConfig();
      if (!config.priceUsd) {
        send(res, 409, {
          error: "The price isn't posted yet, so this page can't charge a card.",
        });
        return;
      }
      if (!config.provider) {
        send(res, 409, {
          error: "Card checkout isn't turned on yet. Email the order and we'll send payment details.",
        });
        return;
      }
      const order = orderFrom(await readBody(req));
      const origin = "http://" + (req.headers.host || HOST + ":" + PORT);
      const checkoutUrl = config.provider === "stripe"
        ? await stripeCheckout(order, origin)
        : await squareCheckout(order, origin);
      send(res, 200, { url: checkoutUrl });
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      send(res, 405, { error: "Method not allowed." });
      return;
    }

    // Prefer extensionless paths: /mechanics.html -> /mechanics
    if (
      url.pathname.length > 1 &&
      url.pathname.toLowerCase().endsWith(".html")
    ) {
      const clean = url.pathname.slice(0, -5) + (url.search || "");
      res.writeHead(301, { Location: clean === "/index" ? "/" : clean });
      res.end();
      return;
    }

    const file = safeFile(url.pathname);
    if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      send(res, 404, "Not found", "text/plain; charset=utf-8");
      return;
    }
    const type = TYPES[path.extname(file)] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": type,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    fs.createReadStream(file).pipe(res);
  } catch (error) {
    send(res, 400, { error: error.message || "Could not complete that." });
  }
});

server.listen(PORT, HOST, () => {
  console.log("Mychanic site at http://" + HOST + ":" + PORT + "/");
});
