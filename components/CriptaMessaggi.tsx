"use client";

import { useEffect, useMemo, useState } from "react";

// --- helpers base64 ---
const te = new TextEncoder();
const td = new TextDecoder();

const toB64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
};

const fromB64 = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

// --- crypto ---
async function deriveKey(password: string, salt: Uint8Array) {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    te.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 310_000, hash: "SHA-256" },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptText(plaintext: string, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const ctBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    te.encode(plaintext)
  );

  return JSON.stringify({
    v: 1,
    alg: "AES-GCM",
    kdf: "PBKDF2-SHA256",
    it: 310000,
    salt: toB64(salt),
    iv: toB64(iv),
    ct: toB64(ctBuffer),
  });
}

type PayloadV1 = {
  v: number;
  alg: string;
  kdf: string;
  it: number;
  salt: string;
  iv: string;
  ct: string;
};

function looksLikePayload(str: string): str is string {
  try {
    const p = JSON.parse(str) as Partial<PayloadV1>;
    return !!p && typeof p === "object" && "ct" in p && "iv" in p && "salt" in p;
  } catch {
    return false;
  }
}

async function decryptText(payloadJson: string, password: string) {
  const p = JSON.parse(payloadJson) as PayloadV1;
  const salt = fromB64(p.salt);
  const iv = fromB64(p.iv);
  const key = await deriveKey(password, salt);
  const ct = fromB64(p.ct);
  const ptBuffer = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return td.decode(ptBuffer);
}

// --- messaggi demo ---
const RANDOM_MSGS = [
  "La fortuna aiuta gli audaci.",
  "Domani sveglia presto e si pedala!",
  "Ricordati di chiamare Donatella ❤️",
  "ROI box auto: aggiornare spese condominiali.",
  "Appello: serve tester per Gestione Affitto Studenti.",
];

const LS_KEYS = {
  payload: "cripta.payload.last",
  message: "cripta.message.last"
};

export default function CriptaMessaggi() {
  const [message, setMessage] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [payload, setPayload] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<"payload" | "output" | "link" | null>(null);

  // Load from URL hash (? or #) and localStorage
  useEffect(() => {
    try {
      const hash = window.location.hash || "";
      if (hash.startsWith("#p=")) {
        const enc = decodeURIComponent(hash.slice(3));
        setPayload(enc);
      } else {
        const saved = localStorage.getItem(LS_KEYS.payload);
        if (saved) setPayload(saved);
      }
      const savedMsg = localStorage.getItem(LS_KEYS.message);
      if (savedMsg) setMessage(savedMsg);
    } catch {}
  }, []);

  useEffect(() => {
    try {
      if (payload) localStorage.setItem(LS_KEYS.payload, payload);
    } catch {}
  }, [payload]);

  useEffect(() => {
    try {
      if (message) localStorage.setItem(LS_KEYS.message, message);
    } catch {}
  }, [message]);

  const handleRandom = () => {
    const pick = RANDOM_MSGS[Math.floor(Math.random() * RANDOM_MSGS.length)];
    setMessage(pick);
  };

  const handleEncrypt = async () => {
    setError(null);
    setOutput("");
    try {
      if (!message || !password) return setError("Per cifrare: compila 'Messaggio' + 'Password' e premi Cripta.");
      setBusy(true);
      const p = await encryptText(message, password);
      setPayload(p);
    } catch (e) {
      console.error(e);
      setError("Errore nella cifratura.");
    } finally {
      setBusy(false);
    }
  };

  const handleDecrypt = async () => {
    setError(null);
    try {
      // UX FIX: se il campo payload è vuoto ma il campo message contiene JSON, usa quello
      const candidate = payload || (looksLikePayload(message) ? message : "");
      if (!candidate) {
        return setError("Per decifrare: incolla nel campo 'Payload cifrato' il JSON ricevuto (o incollalo nel campo Messaggio) e inserisci la password.");
      }
      if (!password) {
        return setError("Inserisci la password usata in fase di cifratura.");
      }
      setBusy(true);
      const pt = await decryptText(candidate, password);
      setOutput(pt);
    } catch (e) {
      console.error(e);
      setError("Password errata o payload non valido. Assicurati di aver incollato il JSON cifrato completo.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string, kind: "payload" | "output" | "link") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(null), 1200);
    } catch {}
  };

  const shareLink = useMemo(() => {
    if (!payload) return "";
    const url = new URL(window.location.href);
    url.hash = `p=${encodeURIComponent(payload)}`; // uso hash per evitare logging server
    return url.toString();
  }, [payload]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          onClick={handleRandom}
          className="rounded-lg border px-3 py-1 text-sm hover:bg-gray-50"
          type="button"
        >
          Messaggio casuale
        </button>
        <button
          onClick={() => { setMessage(""); setPayload(""); setOutput(""); setError(null); }}
          className="rounded-lg border px-3 py-1 text-sm hover:bg-gray-50"
          type="button"
        >
          Pulisci
        </button>
      </div>

      <label className="text-xs font-semibold">Messaggio (per CIFRARE) oppure incolla qui il payload JSON (verrà riconosciuto automaticamente)</label>
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        rows={3}
        className="w-full rounded-lg border p-2 text-sm"
        placeholder='Esempio messaggio: "Ciao Andrea" — Oppure incolla qui un JSON tipo {"v":1,"ct":"..."} per DECIFRARE'
      />

      <div className="flex items-center gap-2">
        <input
          type={showPassword ? "text" : "password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-lg border p-2 text-sm"
          placeholder="Password"
        />
        <label className="flex items-center gap-1 text-sm">
          <input
            type="checkbox"
            checked={showPassword}
            onChange={(e) => setShowPassword(e.target.checked)}
          />
          Mostra
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          onClick={handleEncrypt}
          disabled={busy}
          className="rounded-lg bg-black text-white px-4 py-1 text-sm disabled:opacity-50"
          type="button"
        >
          Cripta
        </button>
        <button
          onClick={handleDecrypt}
          disabled={busy}
          className="rounded-lg bg-blue-600 text-white px-4 py-1 text-sm disabled:opacity-50"
          type="button"
        >
          Decripta
        </button>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="grid gap-2">
        <label className="text-xs font-semibold">Payload cifrato (JSON per DECIFRARE)</label>
        <textarea
          value={payload}
          onChange={(e) => setPayload(e.target.value)}
          rows={5}
          className="w-full rounded-lg border p-2 font-mono text-xs"
          placeholder='Incolla qui un JSON cifrato (es. {"v":1,"alg":"AES-GCM","kdf":"PBKDF2-SHA256","it":310000,"salt":"...","iv":"...","ct":"..."})'
        />
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => copy(payload, "payload")}
            disabled={!payload}
            className="rounded-lg border px-3 py-1 text-sm disabled:opacity-50 hover:bg-gray-50"
            type="button"
          >
            {copied === "payload" ? "Copiato!" : "Copia payload"}
          </button>
          <button
            onClick={() => copy(shareLink, "link")}
            disabled={!payload}
            className="rounded-lg border px-3 py-1 text-sm disabled:opacity-50 hover:bg-gray-50"
            type="button"
          >
            {copied === "link" ? "Link copiato!" : "Crea link condivisibile"}
          </button>
        </div>
      </div>

      <div className="grid gap-2">
        <label className="text-xs font-semibold">Testo decifrato (RISULTATO)</label>
        <textarea
          readOnly
          value={output}
          rows={3}
          className="w-full rounded-lg border p-2 text-sm"
          placeholder="Qui comparirà il testo in chiaro dopo 'Decripta'…"
        />
        <div>
          <button
            onClick={() => copy(output, "output")}
            disabled={!output}
            className="rounded-lg border px-3 py-1 text-sm disabled:opacity-50 hover:bg-gray-50"
            type="button"
          >
            {copied === "output" ? "Copiato!" : "Copia testo"}
          </button>
        </div>
      </div>

      <p className="text-[11px] text-gray-500">
        Tutto avviene localmente nel browser usando Web Crypto (PBKDF2 + AES-GCM).
        Il link utilizza l'hash URL (#p=...) per evitare invii al server.
      </p>
    </div>
  );
}
