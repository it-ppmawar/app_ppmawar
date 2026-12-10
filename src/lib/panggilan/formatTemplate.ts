export interface RenderPanggilanTemplateParams {
  template: string;
  bahasa?: string;
  jenisSuara?: string;
  nama?: string;
  kamar?: string;
  asrama?: string;
  tujuan?: string;
  pemanggil?: string;
  teks?: string;
}

export function getDefaultTujuanByBahasa(bahasa?: string): string {
  switch (bahasa) {
    case 'ar':
      return 'مكتب الإدارة';
    case 'en':
      return 'the office';
    default:
      return 'kantor pengurus';
  }
}

export function getSamplePreviewValues(bahasa?: string) {
  switch (bahasa) {
    case 'ar':
      return {
        nama: 'أحمد فوزي',
        kamar: 'الإخلاص',
        asrama: 'السكن أ',
        tujuan: 'مكتب الإدارة',
        pemanggil: 'ولي الأمر',
        teks: 'يُرجى الحضور فوراً.',
      };
    case 'jv':
      return {
        nama: 'Ahmad Fauzi',
        kamar: 'Al-Ikhlas',
        asrama: 'Asrama A',
        tujuan: 'kantor pengurus',
        pemanggil: 'tiyang sepuh',
        teks: 'Kasuwun enggal rawuh.',
      };
    case 'en':
      return {
        nama: 'Ahmad Fauzi',
        kamar: 'Al-Ikhlas',
        asrama: 'Dormitory A',
        tujuan: 'the office',
        pemanggil: 'your parent',
        teks: 'Please report immediately.',
      };
    default:
      return {
        nama: 'Ahmad Fauzi',
        kamar: 'Kamar Al-Ikhlas',
        asrama: 'Asrama A',
        tujuan: 'kantor pengurus',
        pemanggil: 'orang tua',
        teks: 'Harap segera hadir.',
      };
  }
}

/**
 * Menyisipkan placeholder `{pemanggil}` ke template lama yang sudah punya `{tujuan}`
 * tanpa mengubah bagian salam/kalimat kustom yang sudah diedit admin.
 */
export function injectPemanggilIntoTemplate(
  template: string,
  bahasa?: string,
  jenisSuara?: string
): string {
  if (!template || template.includes('{pemanggil}') || !template.includes('{tujuan}')) {
    return template;
  }

  if (bahasa === 'ar') {
    const isFeminine = jenisSuara === 'wanita' || template.includes('الطالبة');
    const clause = isFeminine ? '، حيث ينتظرها {pemanggil}' : '، حيث ينتظره {pemanggil}';
    return template.replace(/(\{tujuan\}(?:\s+فوراً)?)/, `$1${clause}`);
  }

  if (bahasa === 'jv') {
    return template.replace(/\{tujuan\}/, '{tujuan}, dipunentosi dening {pemanggil}');
  }

  if (bahasa === 'en') {
    return template.replace(/\{tujuan\}/, '{tujuan}, as {pemanggil} is waiting for you');
  }

  // Default Bahasa Indonesia
  return template.replace(/\{tujuan\}/, '{tujuan}, ditunggu oleh {pemanggil}');
}

/**
 * Merender template panggilan dengan substitusi placeholder dan pembersihan otomatis
 * klausa `{pemanggil}` ketika kolom pemanggil/yang menunggu dikosongkan.
 */
export function renderPanggilanTemplate(params: RenderPanggilanTemplateParams): string {
  const {
    template,
    bahasa = 'id',
    jenisSuara,
    nama = '',
    kamar = '',
    asrama = '',
    tujuan = '',
    pemanggil = '',
    teks = '',
  } = params;

  const cleanPemanggil = pemanggil.trim();
  const cleanTujuan = tujuan.trim() || getDefaultTujuanByBahasa(bahasa);
  let result = template;

  if (cleanPemanggil) {
    if (result.includes('{pemanggil}')) {
      result = result.replace(/\{pemanggil\}/g, cleanPemanggil);
    } else if (result.trim() !== '{teks}' && result.includes('{tujuan}')) {
      // Jika admin memakai format kustom tanpa {pemanggil} namun kolom pemanggil diisi,
      // tetap sisipkan secara alami agar input pemanggil selalu terbaca di TOA.
      result = injectPemanggilIntoTemplate(result, bahasa, jenisSuara).replace(
        /\{pemanggil\}/g,
        cleanPemanggil
      );
    }
  } else if (result.includes('{pemanggil}')) {
    // Hapus klausa penghubung pemanggil agar kalimat tetap utuh & alami saat kosong
    result = result
      .replace(/,\s*(?:karena\s+)?ditunggu\s+oleh\s*\{pemanggil\}/gi, '')
      .replace(/[،,]\s*حيث\s+ينتظر(?:ه|ها)\s*\{pemanggil\}/g, '')
      .replace(/,\s*dipunentosi\s+dening\s*\{pemanggil\}/gi, '')
      .replace(/,\s*as\s+\{pemanggil\}\s+is\s+waiting(?:\s+for\s+you)?/gi, '')
      .replace(/\{pemanggil\}/g, '')
      .replace(/\s+([.,،!?])/g, '$1')
      .replace(/\s{2,}/g, ' ');
  }

  return result
    .replace(/\{nama\}/g, nama)
    .replace(/\{kamar\}/g, kamar)
    .replace(/\{asrama\}/g, asrama)
    .replace(/\{tujuan\}/g, cleanTujuan)
    .replace(/\{teks\}/g, teks)
    .trim();
}
