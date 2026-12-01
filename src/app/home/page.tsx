import Image from 'next/image';
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import BottomNav from '@/components/BottomNav';
import AthleteSidebar from '@/components/AthleteSidebar';
import { getRoleLabel, shouldHideNutritionInfo } from '@/lib/roles';
import LogoutButton from '@/components/auth/LogoutButton';
import Link from 'next/link';
import { type IngestaTipo } from '@/lib/nutrition';
import { todayAR } from '@/lib/date';
import HidratacionCard from './HidratacionCard';

export const dynamic = 'force-dynamic';

type ItemSnippet = {
  id_item: number;
  kcal: number | string;
  nombre_manual: string | null;
  alimentos: { nombre: string } | Array<{ nombre: string }> | null;
  alimentos_barcode: { nombre: string } | Array<{ nombre: string }> | null;
};

type IngestaRow = {
  id_ingesta: number;
  tipo: string;
  kcal_total: number | string;
  proteinas_total_g: number | string;
  grasas_total_g: number | string;
  carbs_total_g: number | string;
  items: ItemSnippet[] | null;
};

function toNum(v: number | string | null | undefined): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return parseFloat(v) || 0;
  return 0;
}

function mealLabel(tipo: string): string {
  if (tipo === 'colacion') return 'Colaciones';
  if (tipo === 'suplemento') return 'Suplementos';
  return tipo.charAt(0).toUpperCase() + tipo.slice(1);
}

function getAlimentoName(item: ItemSnippet): string | undefined {
  const barcodeNombre = Array.isArray(item.alimentos_barcode)
    ? item.alimentos_barcode[0]?.nombre
    : item.alimentos_barcode?.nombre;
  if (barcodeNombre) return barcodeNombre;
  if (Array.isArray(item.alimentos)) return item.alimentos[0]?.nombre ?? item.nombre_manual ?? undefined;
  return (item.alimentos as { nombre: string } | null)?.nombre ?? item.nombre_manual ?? undefined;
}

export default async function HomePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const today = todayAR();

  // Las cuatro consultas son independientes entre si: se lanzan juntas (antes iban una detras de otra,
  // sumando cuatro viajes a la base en cada visita a /home).
  const [{ data: profile }, { data: physicalData }, { data: ingestasData }, { data: hidratacionData }] = await Promise.all([
    supabase.from('profiles').select('nombre, apellido, role').eq('user_id', user.id).single(),
    supabase.from('physical_data').select('get_kcal, proteinas_g, carbohidratos_g, grasas_g').eq('user_id', user.id).single(),
    supabase
      .from('ingestas')
      .select(`
      id_ingesta, tipo, kcal_total, proteinas_total_g, grasas_total_g, carbs_total_g,
      items(id_item, kcal, nombre_manual, alimentos(nombre), alimentos_barcode(nombre))
    `)
      .eq('id_usuario', user.id)
      .eq('fecha', today),
    supabase.from('hidratacion').select('ml_total').eq('id_usuario', user.id).eq('fecha', today).single(),
  ]);

  if (!profile) redirect('/login');
  if (profile.role === 'investigador') redirect('/dashboard');

  const hideNutrition = shouldHideNutritionInfo(profile.role);

  const mlHoy = hidratacionData?.ml_total ?? 0;
  const ingestas = (ingestasData ?? []) as IngestaRow[];

  const totalKcal = ingestas.reduce((a, i) => a + toNum(i.kcal_total), 0);
  const totalProte = ingestas.reduce((a, i) => a + toNum(i.proteinas_total_g), 0);
  const totalCarbs = ingestas.reduce((a, i) => a + toNum(i.carbs_total_g), 0);
  const totalGrasas = ingestas.reduce((a, i) => a + toNum(i.grasas_total_g), 0);

  const metaKcal = toNum(physicalData?.get_kcal) || 2000;
  const metaProte = toNum(physicalData?.proteinas_g) || 100;
  const metaCarbs = toNum(physicalData?.carbohidratos_g) || 250;
  const metaGrasas = toNum(physicalData?.grasas_g) || 70;

  const pctKcal = Math.min(100, Math.round((totalKcal / metaKcal) * 100));

  const mealStatusList: IngestaTipo[] = ['desayuno', 'almuerzo', 'merienda', 'cena', 'colacion'];
  const completedMeals = new Set(
    ingestas.filter((i) => (i.items?.length ?? 0) > 0).map((i) => i.tipo)
  );
  const loadedCount = mealStatusList.filter((t) => completedMeals.has(t)).length;
  const recentIngestas = ingestas.filter((i) => (i.items?.length ?? 0) > 0).slice(0, 3);

  const r = 36;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pctKcal / 100) * circ;

  return (
    <>
      <AthleteSidebar nombre={profile.nombre} apellido={profile.apellido ?? ''} roleLabel={getRoleLabel(profile.role)} />

      <div key="home" className="app-bg min-h-dvh pb-24 lg:pb-0 lg:pl-64 overflow-x-hidden">

        {/* Mobile-only header */}
        <header className="lg:hidden bg-white/80 backdrop-blur px-4 py-4 flex items-center justify-between border-b border-gray-200/70 sticky top-0 z-30" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}>
          <div className="flex items-center gap-2.5">
            <Image src="/logo.png" alt="Logo NutriScan" width={32} height={32} className="w-8 h-8" />
            <Image src="/tituloNutriScanNEGRO.png" alt="NutriScan" width={120} height={24} className="h-6 w-auto" />
          </div>
          <LogoutButton />
        </header>

        {/* Desktop page header */}
        <div className="hidden lg:block px-8 py-6">
          <p className="rise text-base text-gray-600">Hola, {profile.nombre} 🔥</p>
          <h1 className="rise text-3xl font-bold tracking-tight text-gray-900" style={{ '--i': 1 } as React.CSSProperties}>Tu día en NutriScan</h1>
        </div>

        <main className="w-full px-4 py-6 max-w-full mx-auto lg:px-8 lg:py-8 overflow-x-hidden">

          {/* Mobile greeting */}
          <div className="rise mb-5 lg:hidden">
            <p className="text-base text-gray-600">Hola, {profile.nombre} 🔥</p>
            <h1 className="text-2xl font-bold tracking-tight text-gray-900">Tu día en NutriScan</h1>
          </div>

          <div className="w-full max-w-full grid grid-cols-1 gap-5 lg:grid-cols-[3fr_2fr] lg:items-start">

            {/* Left column */}
            <div className="space-y-5 w-full max-w-full mx-auto">
              {/* Calorie card */}
              {hideNutrition ? (
                <div
                  className="rise w-full max-w-full mx-auto rounded-2xl text-white p-5"
                  style={{ '--i': 1, background: 'radial-gradient(420px 220px at 100% 0, rgb(255 255 255 / 0.16), transparent 70%), linear-gradient(135deg, #1e3a8a 0%, #1d4ed8 48%, #047857 100%)', boxShadow: '0 10px 30px -12px rgb(29 78 216 / 0.55)' } as React.CSSProperties}
                >
                  <p className="text-xs text-white/80 uppercase tracking-wider font-semibold">Registro de comidas</p>
                  <p className="text-xl font-bold mt-1">Registrá lo que comiste hoy</p>
                  <p className="text-sm text-white/80 mt-1">{loadedCount}/5 comidas cargadas</p>
                </div>
              ) : (
                <div
                  className="rise w-full max-w-full mx-auto rounded-2xl text-white p-5"
                  style={{ '--i': 1, background: 'radial-gradient(420px 220px at 100% 0, rgb(255 255 255 / 0.16), transparent 70%), linear-gradient(135deg, #1e3a8a 0%, #1d4ed8 48%, #047857 100%)', boxShadow: '0 10px 30px -12px rgb(29 78 216 / 0.55)' } as React.CSSProperties}
                >
                  <div className="flex flex-wrap items-center gap-5">
                    <div className="relative w-24 h-24 flex-shrink-0">
                      <svg className="w-full h-full -rotate-90" viewBox="0 0 88 88">
                        <circle cx="44" cy="44" r={r} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="8" />
                        <circle cx="44" cy="44" r={r} fill="none" stroke="white" strokeWidth="8"
                          strokeDasharray={circ} strokeDashoffset={offset} strokeLinecap="round"
                          className="ring-in" style={{ '--ring-from': circ } as React.CSSProperties} />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-white">
                        <span className="text-xl font-bold leading-none tabular-nums">{pctKcal}%</span>
                        <span className="text-xs text-white/75 mt-0.5">META</span>
                      </div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-white/80 uppercase tracking-wider font-semibold">Calorías hoy</p>
                      <p className="text-3xl font-bold mt-0.5 leading-tight tabular-nums tracking-tight">
                        {Math.round(totalKcal)}{' '}
                        <span className="text-base font-normal text-white/75">/ {Math.round(metaKcal)} kcal</span>
                      </p>
                      <p className="text-sm text-white/80 mt-1">🔥 Faltan {Math.max(0, Math.round(metaKcal - totalKcal))} kcal</p>
                    </div>
                  </div>
                  <div className="mt-5 space-y-2.5">
                    <MacroBar label="CARBS" current={totalCarbs} target={metaCarbs} color="#f59e0b" unit="g" />
                    <MacroBar label="PROTEÍNAS" current={totalProte} target={metaProte} color="#ef4444" unit="g" />
                    <MacroBar label="GRASAS" current={totalGrasas} target={metaGrasas} color="#8b5cf6" unit="g" />
                  </div>
                </div>
              )}

              {/* Recent meals */}
              {recentIngestas.length > 0 ? (
                <div className="card-surface rise w-full max-w-full mx-auto p-5 overflow-x-hidden" style={{ '--i': 2 } as React.CSSProperties}>
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <h2 className="font-semibold text-gray-900">Últimas comidas</h2>
                    <Link href="/alimentacion" className="text-sm text-blue-700 font-medium hover:underline">Ver todas ›</Link>
                  </div>
                  <div className="divide-y divide-gray-50">
                    {recentIngestas.map((ingesta) => {
                      const itemNames = (ingesta.items ?? []).map(getAlimentoName).filter(Boolean).slice(0, 3).join(' + ');
                      return (
                        <div key={ingesta.id_ingesta} className="flex items-center justify-between py-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-gray-900 truncate">{itemNames || mealLabel(ingesta.tipo)}</p>
                            <p className="text-xs text-gray-500">{mealLabel(ingesta.tipo)}</p>
                          </div>
                          {!hideNutrition && (
                            <div className="text-right flex-shrink-0 ml-4">
                              <p className="text-sm font-bold text-gray-900 tabular-nums">{Math.round(toNum(ingesta.kcal_total))}</p>
                              <p className="text-xs text-gray-500">KCAL</p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="card-surface rise p-6 text-center" style={{ '--i': 2 } as React.CSSProperties}>
                  <p className="text-gray-600 text-sm">Aún no registraste comidas hoy.</p>
                  <Link href="/alimentacion" className="btn-brand mt-4 inline-flex min-h-11 items-center rounded-xl px-5 text-sm font-semibold text-white">
                    Empezar a registrar →
                  </Link>
                </div>
              )}
            </div>

            {/* Right column */}
            <div className="space-y-5 w-full max-w-full mx-auto">
              {/* Meal status */}
              <div className="card-surface rise w-full max-w-full mx-auto p-5 overflow-x-hidden" style={{ '--i': 3 } as React.CSSProperties}>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <h2 className="font-semibold text-gray-900">Estado de carga</h2>
                  <span className="text-sm text-gray-500 tabular-nums">{loadedCount}/5 cargados</span>
                </div>
                <div className="space-y-2">
                  {mealStatusList.map((tipo) => {
                    const done = completedMeals.has(tipo);
                    return (
                      <div key={tipo} className={`flex items-center justify-between px-4 py-3 rounded-xl ${done ? 'bg-emerald-50 ring-1 ring-emerald-100' : 'bg-gray-50'}`}>
                        <div className="flex items-center gap-3">
                          {done ? (
                            <div className="check-pop w-5 h-5 rounded-full bg-emerald-600 flex items-center justify-center flex-shrink-0">
                              <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                              </svg>
                            </div>
                          ) : (
                            <div className="w-5 h-5 rounded-full bg-gray-300 flex items-center justify-center flex-shrink-0">
                              <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6l4 2" />
                              </svg>
                            </div>
                          )}
                          <span className={`text-sm font-medium ${done ? 'text-emerald-900' : 'text-gray-700'}`}>{mealLabel(tipo)}</span>
                        </div>
                        {!done && (
                          <Link href={`/alimentacion?tipo=${tipo}&fecha=${today}`} className="-my-2 rounded-lg px-2 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50">
                            Cargar
                          </Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Hydration */}
              <div className="rise" style={{ '--i': 4 } as React.CSSProperties}>
                <HidratacionCard initialMl={mlHoy} />
              </div>
            </div>

          </div>
        </main>

        <BottomNav />
      </div>
    </>
  );
}

function MacroBar({ label, current, target, color, unit }: {
  label: string; current: number; target: number; color: string; unit: string;
}) {
  const displayCurrent = Math.round(current);
  const displayTarget = Math.round(target);
  const pct = displayTarget > 0 ? Math.min(100, Math.round((displayCurrent / displayTarget) * 100)) : 0;
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-white/85 font-medium">{label}</span>
        <span className="text-xs text-white/85 text-right tabular-nums">
          {displayCurrent}/{displayTarget}{unit}
        </span>
      </div>
      <div className="h-2.5 w-full rounded-full bg-white/25 overflow-hidden">
        <div
          className="bar-grow h-full rounded-full"
          style={{ width: pct >= 100 ? '100%' : `${pct}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}
