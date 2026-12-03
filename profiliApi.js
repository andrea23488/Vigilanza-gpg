import { supabase } from './supabase';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';

async function getCurrentUser() {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error) {
    throw error;
  }

  if (!session?.user) {
    throw new Error('Utente non autenticato.');
  }

  return session.user;
}

export async function caricaProfiloUtente() {
  const user = await getCurrentUser();

  const { data, error } = await supabase
    .from('profili')
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data;
}

export async function salvaProfiloUtente(profilo, { parziale = false, utenteAtteso } = {}) {
  const user = await getCurrentUser();

  if (utenteAtteso && user.id !== utenteAtteso) throw new Error('Sessione cambiata. Accedi di nuovo.');
  const payload = {
    user_id: user.id,
    nome: profilo.nome || '',
    cognome: profilo.cognome || '',
    azienda: profilo.azienda || '',
    ruolo: profilo.ruolo || '',
    sede: profilo.sede || '',
    punto_partenza: profilo.punto_partenza || '',
    in_servizio_dal:
      profilo.in_servizio_dal === '' ||
      profilo.in_servizio_dal === null ||
      profilo.in_servizio_dal === undefined
        ? null
        : Number(profilo.in_servizio_dal),
    updated_at: new Date().toISOString(),
  };

  // codice_gpg è un campo UNIQUE.
  // Se questa funzione viene usata per aggiornare solo foto o altri dati,
  // NON dobbiamo sovrascrivere il codice esistente con stringa vuota.
  if (profilo.codice_gpg !== undefined) {
    const codiceGpg = String(profilo.codice_gpg || '')
      .trim()
      .toUpperCase();

    payload.codice_gpg = codiceGpg || null;
  }

  if (profilo.foto_url !== undefined) {
    payload.foto_url = profilo.foto_url;
  };

  if (parziale) {
    for (const campo of Object.keys(payload)) {
      if (campo !== 'user_id' && campo !== 'updated_at' && profilo[campo] === undefined) delete payload[campo];
    }
  }

  const { data, error } = await supabase
    .from('profili')
    .upsert(payload, {
      onConflict: 'user_id',
      ...(parziale ? { defaultToNull: false } : {}),
    })
    .select()
    .single();

  if (error) {
    throw error;
  }

  return data;
}

export async function caricaFotoProfilo(uriLocale, utenteAtteso) {
  const user = await getCurrentUser();

  if (utenteAtteso && user.id !== utenteAtteso) throw new Error('Sessione cambiata. Accedi di nuovo.');

  if (!uriLocale) {
    throw new Error('Nessuna foto selezionata.');
  }

  const base64 = await FileSystem.readAsStringAsync(
    uriLocale,
    {
      encoding: FileSystem.EncodingType.Base64,
    }
  );

  const filePath = `${user.id}/avatar.jpg`;

  const { error: uploadError } = await supabase.storage
    .from('profili')
    .upload(
      filePath,
      decode(base64),
      {
        contentType: 'image/jpeg',
        upsert: true,
      }
    );

  if (uploadError) {
    throw uploadError;
  }

  const { data } = supabase.storage
    .from('profili')
    .getPublicUrl(filePath);

  const publicUrl = data?.publicUrl;

  if (!publicUrl) {
    throw new Error(
      'Impossibile ottenere l’URL della foto.'
    );
  }

  return publicUrl;
}

export async function eliminaFotoProfiloCloud() {
  const user = await getCurrentUser();

  const filePath = `${user.id}/avatar.jpg`;

  const { error } = await supabase.storage
    .from('profili')
    .remove([filePath]);

  if (error) {
    throw error;
  }

  return true;
}