// Crea un link de pago de Mercado Pago (Checkout Pro) con el monto exacto de la venta.
// El token vive solo en variables de entorno del hosting (MP_ACCESS_TOKEN). Ver CONFIGURAR-MERCADOPAGO.md.
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Método no permitido" }); }
  const token = process.env.MP_ACCESS_TOKEN;
  if (!token) return res.status(501).json({ error: "Falta configurar MP_ACCESS_TOKEN en el hosting." });
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  const amount = Math.round(Number(body?.amount) * 100) / 100;
  if (!(amount > 0) || amount > 50000000) return res.status(400).json({ error: "Monto inválido" });
  const title = String(body?.title || "Compra").slice(0, 120);
  const reference = String(body?.reference || "").slice(0, 60);
  try {
    const r = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ title, quantity: 1, unit_price: amount, currency_id: "ARS" }], external_reference: reference, binary_mode: true })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("MP error", r.status, JSON.stringify(j).slice(0, 400)); return res.status(502).json({ error: "Mercado Pago rechazó la solicitud (revisá el token)." }); }
    return res.status(200).json({ link: j.init_point, id: j.id });
  } catch (err) {
    console.error("MP fetch", err);
    return res.status(502).json({ error: "No se pudo conectar con Mercado Pago." });
  }
};
