import { redirect } from 'next/navigation';

/** Redirect otomatis link/bookmark lama Tabel Jadwal ke sub-tab Tabel Grid pada halaman Jadwal. */
export default function TabelJadwalRedirectPage() {
  redirect('/dashboard/jadwal?view=tabel');
}
