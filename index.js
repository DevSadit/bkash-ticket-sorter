require("dotenv").config();
const express = require("express");
const Groq = require("groq-sdk");

const app = express();
app.use(express.json());

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// ─── GET /health ───────────────────────────────────────────
app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

// ─── POST /sort-ticket ─────────────────────────────────────
app.post("/sort-ticket", async (req, res) => {
  const { ticket_id, channel, locale, message } = req.body;

  if (!ticket_id || !message) {
    return res
      .status(400)
      .json({ error: "ticket_id and message are required" });
  }

  const prompt = `You are a bKash customer support classifier. Analyze this customer message and return ONLY valid JSON, no explanation, no markdown, no backticks.

Message: "${message}"
Locale: ${locale || "en"}

Return JSON with exactly these fields:
- case_type: one of [wrong_transfer, payment_failed, refund_request, phishing_or_social_engineering, other]
- severity: one of [low, medium, high, critical]
- department: one of [customer_support, dispute_resolution, payments_ops, fraud_risk]
- agent_summary: 1-2 neutral sentences. NEVER mention PIN, OTP, password, or card number.
- confidence: float between 0.0 and 1.0

Classification rules:
- OTP/PIN/password/scam related → phishing_or_social_engineering, fraud_risk, critical
- Wrong transfer → wrong_transfer, dispute_resolution, high
- Payment failed → payment_failed, payments_ops, high
- Simple refund → refund_request, customer_support, low
- App crash or general → other, customer_support, low

Return ONLY the raw JSON object, nothing else.`;

  try {
    const completion = await groq.chat.completions.create({
      model: "llama-3.1-8b-instant",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.1,
      max_tokens: 500,
    });

    const raw = completion.choices[0].message.content.trim();
    const cleaned = raw.replace(/^```json|^```|```$/gm, "").trim();
    const parsed = JSON.parse(cleaned);

    parsed.ticket_id = ticket_id;
    parsed.human_review_required =
      parsed.severity === "critical" ||
      parsed.case_type === "phishing_or_social_engineering";

    res.json(parsed);
  } catch (err) {
    console.error(err);
    res
      .status(500)
      .json({ error: "Classification failed", detail: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
