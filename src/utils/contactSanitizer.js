/**
 * contactSanitizer.js — Utilitário de censura e sanitização de dados de contato (PWA)
 * 
 * Regras de Negócio (Seção 8 do AGENTS.md):
 * 1. Censura aplica-se a operadores (anti-desintermediação).
 * 2. Cargo 'owner' (administrador/dono) pode passar qualquer contato sem censura.
 * 3. O número cadastrado na plataforma (suporte/admin/dono) passa normalmente sem censura.
 * 4. Sem gatilhos contextuais: termos como "zap", "whats", "telefone", "contato" não ativam censura.
 * 5. Números operacionais legítimos (R$ 100,00, quantidades, IDs, horários) são preservados.
 */

const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gi;
const OBFUSCATED_EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+\s*(?:@|\(at\)|\[at\]|\(arroba\)|\[arroba\]|\barroba\b)\s*[A-Za-z0-9.-]+(?:\s*(?:\.|\(dot\)|\[dot\]|\(ponto\)|\[ponto\]|\bponto\b)\s*[A-Za-z0-9-]{2,})+\b/gi;
const CONTACT_LINKS_REGEX = /\b(?:https?:\/\/)?(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|t\.me|telegram\.me|telegram\.org)\/[a-zA-Z0-9_+/?=&%-]+/gi;
const NON_CONTACT_URL_REGEX = /(?<![@\w.-])(?:https?:\/\/[^\s<>"'`]+|www\.[^\s<>"'`]+|[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}[/?][^\s<>"'`]+)/gi;
const FORMATTED_PHONE_WITH_DDD = /(?<!\w)(?:\+?55\s*)?(?:\(\s*0?\d{2}\s*\)|\b0?\d{2})\s*[-.\s]?\s*(?:9\s*[-.\s]?\s*)?\d{4}\s*[-.\s]?\s*\d{4}\b/g;
const FORMATTED_PHONE_NO_DDD = /\b(?:9\s*[-.\s]?\s*)?\d{4}[-.\s]\d{4}\b/g;
const RAW_PHONE_REGEX = /(?<![\d,./])(?:\+?55)?0?(?:\d{2})(?:9\d{8}|\d{8})(?![\d,./])/g;
const RAW_9_DIGIT_MOBILE = /(?<![\d,./])9[4-9]\d{7}(?![\d,./])/g;

export function isSamePhoneNumber(rawDetected, allowedRaw) {
  if (!rawDetected || !allowedRaw) return false;
  const d1 = String(rawDetected).replace(/\D/g, '');
  const d2 = String(allowedRaw).replace(/\D/g, '');
  if (!d1 || !d2) return false;
  if (d1 === d2) return true;

  const strip55 = (d) => (d.startsWith('55') && d.length >= 12 ? d.slice(2) : d);
  const s1 = strip55(d1);
  const s2 = strip55(d2);
  if (s1 === s2) return true;

  if (s1.length >= 8 && s2.length >= 8) {
    if (s1.endsWith(s2) || s2.endsWith(s1)) return true;
  }
  return false;
}

function extractLinkPhoneDigits(link) {
  try {
    const clean = link.startsWith('http') ? link : `https://${link}`;
    const parsed = new URL(clean);
    const host = parsed.hostname.toLowerCase();
    if (host === 'wa.me') {
      const pathDigits = parsed.pathname.replace(/\D/g, '');
      return pathDigits.length >= 8 ? pathDigits : null;
    }
    if (host.includes('whatsapp.com')) {
      const phoneParam = (parsed.searchParams.get('phone') || '').replace(/\D/g, '');
      return phoneParam.length >= 8 ? phoneParam : null;
    }
    return null;
  } catch {
    return null;
  }
}

export function isWhitelistedContact(match, allowedList = []) {
  if (!allowedList || allowedList.length === 0) return false;
  const cleanMatch = String(match || '').trim().toLowerCase();
  const isExternalLink = /(?:wa\.me|whatsapp\.com|t\.me|telegram\.me)/i.test(cleanMatch);
  const linkPhone = isExternalLink ? extractLinkPhoneDigits(cleanMatch) : null;

  for (const allowed of allowedList) {
    const cleanAllowed = String(allowed || '').trim().toLowerCase();
    if (!cleanAllowed) continue;

    if (cleanAllowed.includes('@')) {
      if (cleanMatch === cleanAllowed) return true;
      continue;
    }

    if (isExternalLink) {
      if (linkPhone && isSamePhoneNumber(linkPhone, cleanAllowed)) return true;
      continue;
    }

    if (isSamePhoneNumber(match, cleanAllowed)) {
      return true;
    }
  }
  return false;
}

function censorSpacedDigits(text, allowedNumbers) {
  let found = false;
  const replaced = text.replace(/\b(?:\d\s+){7,12}\d\b/g, (match) => {
    const rawDigits = match.replace(/\s+/g, '');
    if (rawDigits.length >= 8 && rawDigits.length <= 13) {
      if (isWhitelistedContact(rawDigits, allowedNumbers)) {
        return match;
      }
      found = true;
      return '[contato censurado]';
    }
    return match;
  });
  return { text: replaced, hasContact: found };
}

export function censorContactInfo(text, options = {}) {
  if (!text || typeof text !== 'string') {
    return { censoredText: '', hasContact: false };
  }

  const { allowedNumbers = [], isOwner = false, senderRole = '' } = options;

  // Cargo 'owner' (administrador/dono) pode passar qualquer contato sem censura
  if (isOwner || senderRole === 'owner') {
    return { censoredText: text, hasContact: false };
  }

  let result = text;
  let hasContact = false;

  // 1. Links diretos para WhatsApp e Telegram
  result = result.replace(CONTACT_LINKS_REGEX, (match) => {
    if (isWhitelistedContact(match, allowedNumbers)) {
      return match;
    }
    hasContact = true;
    return '[contato censurado]';
  });

  // 1.5 Preserva links HTTP/HTTPS comuns (não WhatsApp/Telegram) para não censurar IDs numéricos em URLs
  const preservedUrls = [];
  result = result.replace(NON_CONTACT_URL_REGEX, (match) => {
    if (/(?:wa\.me|whatsapp\.com|t\.me|telegram\.me|telegram\.org)/i.test(match)) {
      return match;
    }
    const token = `__VDR_URL_${preservedUrls.length}__`;
    preservedUrls.push(match);
    return token;
  });

  // 2. E-mails
  result = result.replace(EMAIL_REGEX, (match) => {
    if (isWhitelistedContact(match, allowedNumbers)) {
      return match;
    }
    hasContact = true;
    return '[e-mail censurado]';
  });
  result = result.replace(OBFUSCATED_EMAIL_REGEX, (match) => {
    if (isWhitelistedContact(match, allowedNumbers)) {
      return match;
    }
    hasContact = true;
    return '[e-mail censurado]';
  });

  // 3. Telefones formatados com DDD
  result = result.replace(FORMATTED_PHONE_WITH_DDD, (match) => {
    if (isWhitelistedContact(match, allowedNumbers)) {
      return match;
    }
    hasContact = true;
    return '[contato censurado]';
  });

  // 4. Telefones formatados sem DDD
  result = result.replace(FORMATTED_PHONE_NO_DDD, (match) => {
    if (isWhitelistedContact(match, allowedNumbers)) {
      return match;
    }
    hasContact = true;
    return '[contato censurado]';
  });

  // 5. Telefones em sequência contínua de 10 ou 11 dígitos com DDD
  result = result.replace(RAW_PHONE_REGEX, (match) => {
    if (isWhitelistedContact(match, allowedNumbers)) {
      return match;
    }
    hasContact = true;
    return '[contato censurado]';
  });

  // 6. Celular de 9 dígitos sem DDD começando com 9[4-9]
  result = result.replace(RAW_9_DIGIT_MOBILE, (match) => {
    if (isWhitelistedContact(match, allowedNumbers)) {
      return match;
    }
    hasContact = true;
    return '[contato censurado]';
  });

  // 7. Dígitos espaçados propositalmente para burlar filtro
  const spacedRes = censorSpacedDigits(result, allowedNumbers);
  if (spacedRes.hasContact) {
    hasContact = true;
    result = spacedRes.text;
  }

  for (let i = 0; i < preservedUrls.length; i++) {
    result = result.replace(`__VDR_URL_${i}__`, preservedUrls[i]);
  }

  return { censoredText: result, hasContact };
}
