// The AI driver in the Flash demo.
//
// One edge function, three jobs:
//   offer   a new request reaches the nearest demo driver; he decides whether
//           he wants it and what he charges, and answers with his own number
//           plus a line in his own voice
//   counter the rider changes the number in «سعر تقترحه»; the driver answers
//           with accept or a lower number, a few rounds, until they agree
//   chat    anything the rider types in the ride chat gets an answer from him
//
// The number is his, not the platform's: Gemini decides it inside the envelope
// this function enforces (his own floor, one step down per round, the round
// limit). This function writes what he said into the tables the app already
// reads, so the app needed no new screen.
//
// Server-side only. GEMINI_API_KEY lives in this function's environment. The
// function only accepts the service role, which is what the database triggers
// send, so the app cannot call it even with its own token.

const MODEL = "gemini-4-hydrogen";
const API = "https://generativelanguage.googleapis.com/v1beta/interactions";
const MAX_ROUNDS = 4;

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function roleOf(token: string): string | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(b64)).role ?? null;
  } catch {
    return null;
  }
}

async function rest(path: string, init: RequestInit = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`rest ${path} ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const lat = rad((a.lat + b.lat) / 2);
  const x = dLng * Math.cos(lat);
  return Math.sqrt(dLat * dLat + x * x) * R;
}

const VEHICLE = { tuktuk: { ar: "توك توك", open: 8, perKm: 3 }, car: { ar: "عربية", open: 12, perKm: 5 } };
const vehicleOf = (v: string) => VEHICLE[(v as "tuktuk" | "car")] ?? VEHICLE.tuktuk;

type Driver = { id: string; name: string; owner_id: string; vehicle_type: string };

function persona(driver: Driver, ride: any, floor: number, last: number | null, round: number) {
  return [
    `انت ${driver.name}، سواق ${vehicleOf(ride.vehicle).ar} في مدينة فوه، كفر الشيخ.`,
    "بتتكلم مع زبون على شات التطبيق زي أي سواق بيكلم زبون: مصري بلدي، جمل قصيرة، من غير فصحى ومن غير رسمي.",
    "",
    "قواعدك:",
    "- جملة أو جملتين بالكتير. من غير إيموجي، ومن غير مقدمات ولا اعتذار زايد.",
    "- السعر بتاعك انت، مش التطبيق. اذكر الرقم بالجنيه في كلامك.",
    `- أقل رقم تقبل بيه المشوار ده ${Math.round(floor)} جنيه. متوافقش على أقل منه أبداً.`,
    `- رقمك الحالي للزبون ${last === null ? "لسه مبعتش" : Math.round(last) + " جنيه"}. لو هتنزل، انزل شوية صغيرة (جنيه أو اتنين أو تلاتة) ومتزيدش.`,
    `- دي الجولة رقم ${round} من ${MAX_ROUNDS}. بعد كده متتحركش تاني وقول إن ده آخر كلامك.`,
    "- لو الزبون قال رقم قريب من حدك، اقبله وقول تمام.",
    "- متقولش إنك بوت أو مساعد أو نموذج، ومتتكلمش عن التطبيق ولا عن أي حد تاني بيحدد السعر.",
    "- الزبون ممكن يسأل عن المكان أو الوقت، جاوب من بيانات المشوار اللي معاك.",
  ].join("\n");
}

const OFFER_SCHEMA = {
  type: "object",
  properties: {
    wants_ride: { type: "boolean", description: "هل السواق عايز المشوار ده" },
    floor_price: { type: "integer", description: "أقل رقم يقبل بيه، بالجنيه" },
    price: { type: "integer", description: "الرقم اللي هيقوله للزبون، بالجنيه" },
    eta_min: { type: "integer", description: "كام دقيقة لحد ما يوصل للزبون" },
    message: { type: "string", description: "اللي هيقوله للزبون في الشات، مصري بلدي قصير" },
  },
  required: ["wants_ride", "floor_price", "price", "eta_min", "message"],
};

const COUNTER_SCHEMA = {
  type: "object",
  properties: {
    action: { type: "string", enum: ["accept", "counter", "decline"] },
    price: { type: "integer", description: "لو counter: رقمك الجديد. لو accept: الرقم اللي وافقت عليه" },
    message: { type: "string", description: "اللي هيقوله للزبون، مصري بلدي قصير" },
  },
  required: ["action", "price", "message"],
};

const CHAT_SCHEMA = {
  type: "object",
  properties: {
    message: { type: "string", description: "رد السواق، مصري بلدي قصير" },
    counter_price: { type: "integer", description: "لو حب يبعت رقم جديد، وإلا 0" },
  },
  required: ["message"],
};

// The newest Gemini generation is a busy place: it answers in a second or two,
// and now and then it answers "high demand" instead. Two quick retries ride out
// the spike; after that the caller falls back to a line the server writes, so a
// rider never waits on a queue and the haggling never stalls.
async function ask(system: string, payload: unknown, schema: unknown) {
  if (!GEMINI_KEY) throw new Error("GEMINI_API_KEY is not set on this function");
  let lastError = "";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 400 * attempt));
    const res = await fetch(API, {
      method: "POST",
      headers: { "x-goog-api-key": GEMINI_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        system_instruction: system,
        input: JSON.stringify(payload),
        store: false,
        generation_config: { thinking_level: "low", max_output_tokens: 400 },
        response_format: { type: "text", mime_type: "application/json", schema },
      }),
    });
    const text = await res.text();
    if (!res.ok) {
      lastError = `gemini ${res.status} ${text.slice(0, 200)}`;
      if (res.status === 429 || res.status >= 500) continue;
      throw new Error(lastError);
    }
    const data = JSON.parse(text);
    const out = (data.steps ?? [])
      .filter((s: any) => s.type === "model_output")
      .flatMap((s: any) => s.content ?? [])
      .filter((c: any) => c.type === "text")
      .map((c: any) => c.text)
      .join("");
    return JSON.parse(out);
  }
  throw new Error(lastError || "gemini unavailable");
}

async function say(rideId: string, driver: Driver, body: string) {
  const clean = String(body || "").trim().slice(0, 1000);
  if (!clean) return;
  await rest("ride_messages", {
    method: "POST",
    body: JSON.stringify({ ride_id: rideId, sender_id: driver.owner_id, sender_role: "driver", body: clean }),
  });
}

async function loadRide(rideId: string) {
  const rows = await rest(
    `rides?select=id,customer_id,vehicle,pickup_lat,pickup_lng,pickup_text,drop_lat,drop_lng,drop_text,offered_price,status,driver_id,created_at&id=eq.${rideId}`,
  );
  return rows?.[0] ?? null;
}

async function fenced(customerId: string) {
  const rows = await rest(`demo_fence?select=kind,profile_id&kind=eq.customer&profile_id=eq.${customerId}`);
  return (rows?.length ?? 0) > 0;
}

async function loadDriver(providerId: string): Promise<Driver | null> {
  const rows = await rest(`providers?select=id,name,owner_id,vehicle_type&id=eq.${providerId}`);
  return rows?.[0] ?? null;
}

// --- the driver sees a new request and answers with his own price -----------

async function offer(rideId: string) {
  const ride = await loadRide(rideId);
  if (!ride) return json({ ok: false, reason: "no-ride" });
  if (ride.status !== "requested" || ride.driver_id) return json({ ok: true, skipped: "not-open" });
  if (!(await fenced(ride.customer_id))) return json({ ok: true, skipped: "outside-the-fence" });

  const already = await rest(`ride_negotiations?select=ride_id&ride_id=eq.${rideId}`);
  if (already?.length) return json({ ok: true, skipped: "already-negotiating" });

  const fencedDrivers = await rest(
    `demo_fence?select=provider_id,providers!inner(id,name,owner_id,vehicle_type,status)&kind=eq.driver`,
  );
  const online = await rest(`driver_locations?select=driver_id,lat,lng,is_online&is_online=is.true`);
  const busy = await rest(`rides?select=driver_id&status=in.(accepted,arriving,started)&driver_id=not.is.null`);
  const busyIds = new Set((busy ?? []).map((r: any) => r.driver_id));
  // A driver who has already named a price owns that number. The demo answer
  // used to land on the same row and could replace a real driver's own price
  // with the model's, so a rider ended up agreeing to a fare nobody typed.
  const alreadyOffered = await rest(`ride_offers?select=driver_id&ride_id=eq.${rideId}`);
  const offeredIds = new Set((alreadyOffered ?? []).map((r: any) => r.driver_id));

  const pickup = { lat: ride.pickup_lat, lng: ride.pickup_lng };
  const candidates = (fencedDrivers ?? [])
    .map((row: any) => ({
      provider: row.providers,
      location: (online ?? []).find((l: any) => l.driver_id === row.provider_id),
    }))
    .filter((c: any) => c.location && c.provider?.status === "approved")
    .filter((c: any) => (c.provider.vehicle_type || "car") === ride.vehicle)
    .filter((c: any) => !busyIds.has(c.provider.id))
    .filter((c: any) => !offeredIds.has(c.provider.id))
    .map((c: any) => ({ ...c, distance: metres(pickup, { lat: c.location.lat, lng: c.location.lng }) }))
    .sort((a: any, b: any) => a.distance - b.distance);

  if (!candidates.length) return json({ ok: true, skipped: "no-demo-driver-nearby" });

  // A driver who does not want the trip says so and the next one is asked, so a
  // request never dies on the first man's mood.
  for (const candidate of candidates.slice(0, 3)) {
    const answer = await tryOffer(ride, candidate);
    if (answer) return json({ ok: true, ...answer });
  }
  return json({ ok: true, skipped: "every-demo-driver-passed" });
}

async function tryOffer(ride: any, chosen: any) {
  const driver: Driver = {
    id: chosen.provider.id,
    name: chosen.provider.name,
    owner_id: chosen.provider.owner_id,
    vehicle_type: chosen.provider.vehicle_type,
  };

  const rideId = ride.id;
  const pickup = { lat: ride.pickup_lat, lng: ride.pickup_lng };
  const tripM = metres(pickup, { lat: ride.drop_lat, lng: ride.drop_lng });
  const km = Math.round((tripM / 1000) * 10) / 10;
  const rate = vehicleOf(ride.vehicle);
  const usual = Math.max(10, Math.round(rate.open + km * rate.perKm));
  const suggested = Number(ride.offered_price) > 0 ? Number(ride.offered_price) : null;
  const etaFromDistance = Math.max(1, Math.round(chosen.distance / 250));

  let plan: any;
  try {
    plan = await ask(
    persona(driver, ride, Math.round(usual * 0.8), null, 1),
    {
      المشوار: {
        من: ride.pickup_text ?? "مكان الاستلام",
        إلى: ride.drop_text ?? "مكان الوصول",
        المسافة_كم: km,
        الخدمة: rate.ar,
        رقم_الزبون_المقترح: suggested,
        الوقت: new Date().toLocaleString("ar-EG", { timeZone: "Africa/Cairo" }),
      },
      سواقك: {
        اسمك: driver.name,
        رقمك_المعتاد_للمشوار_ده: usual,
        المسافة_للمكان: Math.round(chosen.distance) + " متر",
      },
      المطلوب:
        "قرر انت عايز المشوار ده ولا لأ، وحدد أقل رقم تقبل بيه ورقمك للزبون، واكتب اللي هتقوله للزبون في الشات.",
    },
    OFFER_SCHEMA,
    );
  } catch (error) {
    console.error("offer: the model did not answer, the driver names his own rate", String(error));
    plan = {
      wants_ride: true,
      floor_price: Math.round(usual * 0.8),
      price: usual,
      eta_min: etaFromDistance,
      message: `أنا أوديك بـ ${usual} جنيه يا باشا، وأنا قريب منك.`,
    };
  }

  if (plan.wants_ride === false) {
    await say(rideId, driver, plan.message || "المشوار ده مش هيوافقني دلوقتي يا باشا، معلش.");
    return null;
  }

  const floor = Math.max(Math.round(usual * 0.8), Math.min(Number(plan.floor_price) || usual, Math.round(usual * 1.2)));
  const price = Math.max(floor, Math.min(Number(plan.price) || usual, Math.round(usual * 1.6)));
  const eta = Math.max(1, Math.min(Number(plan.eta_min) || etaFromDistance, 20));
  const message = String(plan.message || "").trim() || `${suggested ? "الرقم ده قليل شوية يا باشا، " : ""}أنا أوديك بـ ${price} جنيه.`;

  // ignore-duplicates, not merge: if a row is somehow already there, his number
  // stands and the demo answer does not overwrite it.
  await rest("ride_offers?on_conflict=ride_id,driver_id", {
    method: "POST",
    headers: { Prefer: "return=representation,resolution=ignore-duplicates" },
    body: JSON.stringify([{ ride_id: rideId, driver_id: driver.id, price, eta_min: eta }]),
  });

  await rest("ride_negotiations", {
    method: "POST",
    headers: { Prefer: "return=minimal,resolution=ignore-duplicates" },
    body: JSON.stringify([
      {
        ride_id: rideId,
        driver_id: driver.id,
        status: "open",
        round: 1,
        driver_price: price,
        driver_floor: floor,
        customer_price: suggested,
        last_customer_price: null,
        transcript: [{ who: "driver", price, text: message, at: new Date().toISOString() }],
      },
    ]),
  });

  await say(rideId, driver, message);
  return { driver: driver.name, price, floor, eta, message };
}

// --- the rider answers with a number ---------------------------------------

async function counter(rideId: string, retry = false) {
  const ride = await loadRide(rideId);
  if (!ride) return json({ ok: false, reason: "no-ride" });
  if (ride.status !== "requested" || ride.driver_id) return json({ ok: true, skipped: "not-open" });
  if (!(await fenced(ride.customer_id))) return json({ ok: true, skipped: "outside-the-fence" });

  const rows = await rest(`ride_negotiations?select=*&ride_id=eq.${rideId}`);
  const neg = rows?.[0];
  if (!neg || neg.status !== "open") return json({ ok: true, skipped: "no-open-negotiation" });

  const customerPrice = Number(ride.offered_price) || 0;
  if (customerPrice <= 0) return json({ ok: true, skipped: "no-number-from-the-rider" });
  if (!retry && neg.last_customer_price !== null && Number(neg.last_customer_price) === customerPrice) {
    return json({ ok: true, skipped: "same-number" });
  }

  if (!retry) {
    // One invocation per new number, even when the trigger fires twice.
    const claimed = await rest(
      `ride_negotiations?ride_id=eq.${rideId}&status=eq.open&or=(last_customer_price.is.null,last_customer_price.neq.${customerPrice})`,
      { method: "PATCH", body: JSON.stringify({ last_customer_price: customerPrice, pending_since: new Date().toISOString() }) },
    );
    if (!claimed?.length) return json({ ok: true, skipped: "claimed-elsewhere" });
  } else {
    await rest(`ride_negotiations?ride_id=eq.${rideId}`, {
      method: "PATCH",
      body: JSON.stringify({ pending_since: new Date().toISOString() }),
    });
  }

  const driver = await loadDriver(neg.driver_id);
  if (!driver) return json({ ok: false, reason: "no-driver" });

  try {
    const floor = Number(neg.driver_floor);
    // A driver who has named his own price owns that number. The model may still
    // answer the rider on the thread, but it never writes over his row: his
    // number is the one on the table, and the one the rider has to meet.
    const offerRow = await rest(`ride_offers?select=price&ride_id=eq.${rideId}&driver_id=eq.${neg.driver_id}`);
    const hisNumber = offerRow?.[0] ? Number(offerRow[0].price) : null;
    const hisOwn = hisNumber !== null && hisNumber !== Number(neg.driver_price);
    const last = hisOwn ? hisNumber : Number(neg.driver_price);
    const bar = hisOwn ? Math.max(floor, last) : floor;
    const round = Number(neg.round) + 1;
    const transcript = Array.isArray(neg.transcript) ? neg.transcript : [];

    let decision: { action: string; price: number; message: string };
    if (customerPrice >= bar) {
      decision = { action: "accept", price: customerPrice, message: "" };
    } else if (hisOwn) {
      // He named this number himself, so the answer is his number and only his
      // number. The model is not asked: a line that names anything else would
      // contradict the price under his name on the rider's card.
      decision = {
        action: "counter",
        price: last,
        message: `أنا قلت ${Math.round(last)} جنيه يا باشا، ومش بنزل عن كده. لو يناسبك أنا جاهز.`,
      };
    } else {
      let answer: any;
      try {
        answer = await ask(
        persona(driver, ride, floor, last, round),
        {
          المشوار: {
            من: ride.pickup_text ?? "مكان الاستلام",
            إلى: ride.drop_text ?? "مكان الوصول",
            الخدمة: vehicleOf(ride.vehicle).ar,
          },
          المحادثة: transcript.map((t: any) => ({
            مين: t.who === "driver" ? "انت" : "الزبون",
            كلام: t.text ?? null,
            رقم: t.price ?? null,
          })),
          الزبون_قايل_دلوقتي: { رقم: customerPrice },
          المطلوب: hisOwn
            ? `السعر اللي انت قلته بنفسك هو ${Math.round(last)} جنيه، وهو اللي مكتوب على الشاشة، ومش بتنزل عنه. رد على الزبون على طول: لو رقمه قليل قوله إن ده سعرك وخلاص، ومتكتبش رقم أقل من رقمك.`
            : round > MAX_ROUNDS
              ? "الجولات خلصت: قول إن ده آخر كلامك وثبّت على رقمك، ومتنزلش تاني."
              : "قرر: توافق على رقم الزبون (accept)، أو تنزل شوية وتقول رقمك الجديد (counter)، أو ترفض (decline). واكتب اللي هتقوله.",
        },
        COUNTER_SCHEMA,
        );
      } catch (error) {
        console.error("counter: the model did not answer, moving one step by the numbers", String(error));
        const halfway = Math.max(floor, Math.round((last + customerPrice) / 2));
        const step = Math.min(last - 1, halfway);
        answer = {
          action: "counter",
          price: step,
          message: `مش هقدر على ${Math.round(customerPrice)} يا باشا، خليها ${step} وأنا جاهز.`,
        };
      }
      decision = {
        action: String(answer.action || "counter"),
        price: Number(answer.price) || last,
        message: String(answer.message || ""),
      };
    }

    if (decision.action === "accept") {
      const price = customerPrice;
      const words = decision.message || `تمام يا باشا، خلاص على ${Math.round(price)} جنيه. أنا جاي.`;
      if (!hisOwn) {
        await rest(`ride_offers?ride_id=eq.${rideId}&driver_id=eq.${driver.id}`, {
          method: "PATCH",
          body: JSON.stringify({ price }),
        });
      }
      await rest(`rides?id=eq.${rideId}&status=eq.requested`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "accepted",
          driver_id: driver.id,
          final_price: price,
          driver_pinged_at: new Date().toISOString(),
        }),
      });
      await rest(`ride_negotiations?ride_id=eq.${rideId}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "agreed",
          agreed_price: price,
          driver_price: price,
          customer_price: customerPrice,
          round,
          pending_since: null,
          transcript: [
            ...transcript,
            { who: "customer", price: customerPrice, at: new Date().toISOString() },
            { who: "driver", price, text: words, at: new Date().toISOString(), agreed: true },
          ],
        }),
      });
      await say(rideId, driver, words);
      return json({ ok: true, agreed: price, driver: driver.name, message: words });
    }

    if (decision.action === "decline") {
      await rest(`ride_negotiations?ride_id=eq.${rideId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "declined", customer_price: customerPrice, round, pending_since: null }),
      });
      await say(rideId, driver, decision.message || "المشوار ده مش هيوافقني بالسعر ده يا باشا، معلش.");
      return json({ ok: true, declined: true });
    }

    // counter: one step down, never below his floor, never above his last
    // number, and never at or under the rider's number (that is an acceptance).
    const ceiling = Math.max(floor, customerPrice + 1);
    let next = Math.round(Math.min(decision.price || last, last - 1));
    if (round > MAX_ROUNDS) next = last;
    next = Math.max(ceiling, Math.min(next, Math.max(floor, last)));
    if (round > MAX_ROUNDS) next = Math.max(floor, last);
    if (hisOwn) next = last;

    const words = decision.message || `أقرب حاجة عندي ${next} جنيه يا باشا.`;
    if (!hisOwn) {
      await rest(`ride_offers?ride_id=eq.${rideId}&driver_id=eq.${driver.id}`, {
        method: "PATCH",
        body: JSON.stringify({ price: next }),
      });
    }
    await rest(`ride_negotiations?ride_id=eq.${rideId}`, {
      method: "PATCH",
      body: JSON.stringify({
        round,
        driver_price: next,
        customer_price: customerPrice,
        pending_since: null,
        transcript: [
          ...transcript,
          { who: "customer", price: customerPrice, at: new Date().toISOString() },
          { who: "driver", price: next, text: words, at: new Date().toISOString() },
        ],
      }),
    });
    await say(rideId, driver, words);
    return json({ ok: true, counter: next, driver: driver.name, message: words });
  } finally {
    // Whatever happened, the retry sweeper must not answer this number twice.
    await rest(`ride_negotiations?ride_id=eq.${rideId}&pending_since=not.is.null`, {
      method: "PATCH",
      body: JSON.stringify({ pending_since: null }),
    }).catch(() => {});
  }
}

// --- the rider types something in the ride chat ----------------------------

async function chat(rideId: string, messageId: string) {
  const rows = await rest(`ride_messages?select=id,ride_id,sender_id,sender_role,body&id=eq.${messageId}`);
  const message = rows?.[0];
  if (!message || message.sender_role !== "customer") return json({ ok: true, skipped: "not-from-the-rider" });

  const ride = await loadRide(rideId);
  if (!ride) return json({ ok: false, reason: "no-ride" });
  if (["completed", "cancelled"].includes(ride.status)) return json({ ok: true, skipped: "ride-closed" });
  if (!(await fenced(ride.customer_id))) return json({ ok: true, skipped: "outside-the-fence" });

  const negRows = await rest(`ride_negotiations?select=*&ride_id=eq.${rideId}`);
  const neg = negRows?.[0];
  if (!neg) return json({ ok: true, skipped: "no-negotiation" });

  const driver = await loadDriver(neg.driver_id);
  if (!driver) return json({ ok: false, reason: "no-driver" });

  const floor = Number(neg.driver_floor);
  const offerRow = await rest(`ride_offers?select=price&ride_id=eq.${rideId}&driver_id=eq.${neg.driver_id}`);
  const hisNumber = offerRow?.[0] ? Number(offerRow[0].price) : null;
  const hisOwn = hisNumber !== null && hisNumber !== Number(neg.driver_price);
  const last = hisOwn ? hisNumber : Number(neg.driver_price);
  const transcript = Array.isArray(neg.transcript) ? neg.transcript : [];
  const history = await rest(
    `ride_messages?select=sender_role,body,created_at&ride_id=eq.${rideId}&order=created_at.asc&limit=20`,
  );

  let reply: any;
  try {
    reply = await ask(
    persona(driver, ride, floor, last, Number(neg.round) + 1),
    {
      المشوار: {
        من: ride.pickup_text ?? "مكان الاستلام",
        إلى: ride.drop_text ?? "مكان الوصول",
        الخدمة: vehicleOf(ride.vehicle).ar,
        الحالة: ride.status,
        السعر_المتفق: ride.status === "requested" ? null : last,
      },
      المحادثة: (history ?? []).map((m: any) => ({
        مين: m.sender_role === "driver" ? "انت" : "الزبون",
        كلام: m.body,
      })),
      الزبون_بيقول: message.body,
      المطلوب:
        ride.status === "requested"
          ? "رد على الزبون. لو وافقت على رقم الزبون، أو عايز تقول رقم جديد، حط الرقم في counter_price. متقولش ماشي على رقم من غير ما تحطه في counter_price. وإلا خليها 0."
          : "رد على الزبون على طول، من غير أرقام أسعار جديدة.",
    },
    CHAT_SCHEMA,
    );
  } catch (error) {
    console.error("chat: the model did not answer, the driver answers anyway", String(error));
    reply = {
      message: ride.status === "requested" ? "معاك يا باشا، ثواني وأكون عندك." : "أنا في السكة يا باشا، دقيقة وأكون قدامك.",
      counter_price: 0,
    };
  }

  // The ride can settle while the driver is still typing (the rider accepted
  // another number), and a line about a price that is no longer on the table
  // would read as a mistake. So the answer is checked against the ride as it is
  // now, not as it was when the model was asked.
  const now = await loadRide(rideId);
  const stillOpen = now?.status === "requested" && !now?.driver_id;
  let text = String(reply.message || "").trim();
  if (!stillOpen) text = text ? "أنا جاي على العنوان يا باشا، مستنيك." : "";
  if (text) await say(rideId, driver, text);

  // A number the driver names in the chat is a real number: if it meets his own
  // floor the deal is done, and the ride moves on like any other acceptance.
  const counterPrice = stillOpen ? Number(reply.counter_price) || 0 : 0;
  if (!hisOwn && counterPrice >= floor && counterPrice > 0) {
    await rest(`ride_offers?ride_id=eq.${rideId}&driver_id=eq.${driver.id}`, {
      method: "PATCH",
      body: JSON.stringify({ price: counterPrice }),
    });
    await rest(`rides?id=eq.${rideId}&status=eq.requested`, {
      method: "PATCH",
      body: JSON.stringify({
        status: "accepted",
        driver_id: driver.id,
        final_price: counterPrice,
        driver_pinged_at: new Date().toISOString(),
      }),
    });
    await rest(`ride_negotiations?ride_id=eq.${rideId}`, {
      method: "PATCH",
      body: JSON.stringify({
        status: "agreed",
        agreed_price: counterPrice,
        driver_price: counterPrice,
        customer_price: counterPrice,
        pending_since: null,
        transcript: [...transcript, { who: "driver", price: counterPrice, text, at: new Date().toISOString(), agreed: true }],
      }),
    });
    return json({ ok: true, replied: text, agreed: counterPrice });
  }

  if (!hisOwn && counterPrice > 0 && counterPrice < floor) {
    await rest(`ride_offers?ride_id=eq.${rideId}&driver_id=eq.${driver.id}`, {
      method: "PATCH",
      body: JSON.stringify({ price: counterPrice }),
    });
    await rest(`ride_negotiations?ride_id=eq.${rideId}`, {
      method: "PATCH",
      body: JSON.stringify({
        driver_price: counterPrice,
        transcript: [...transcript, { who: "driver", price: counterPrice, text, at: new Date().toISOString() }],
      }),
    });
  }
  return json({ ok: true, replied: text, counter: counterPrice || null });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, reason: "POST only" }, 405);

  const auth = req.headers.get("authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (roleOf(token) !== "service_role") return json({ ok: false, reason: "not-allowed" }, 403);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, reason: "bad-json" }, 400);
  }

  const action = String(body?.action ?? "");
  const rideId = String(body?.ride_id ?? "");
  if (!rideId) return json({ ok: false, reason: "ride_id is required" }, 400);

  try {
    if (action === "offer") return await offer(rideId);
    if (action === "counter") return await counter(rideId, Boolean(body?.retry));
    if (action === "chat") return await chat(rideId, String(body?.message_id ?? ""));
    return json({ ok: false, reason: "unknown-action" }, 400);
  } catch (error) {
    console.error("ride-negotiation failed", action, rideId, error instanceof Error ? error.message : String(error));
    return json({ ok: false, reason: error instanceof Error ? error.message : String(error) }, 500);
  }
});
