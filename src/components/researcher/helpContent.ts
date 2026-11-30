/**
 * Contenido de la guía de ayuda ("i") de cada pantalla del panel de investigador.
 * Está acá, aparte de los componentes, para poder editar los textos sin tocar UI.
 * Cada pantalla se indexa por `HelpId`; las pantallas con sub-pestañas tienen un
 * contenido por pestaña. Los umbrales se leen de las constantes reales (los
 * mismos que usan el cálculo y la pantalla), nunca se escriben a mano.
 */
import { UMBRAL_CONFIANZA_ALTA, UMBRAL_TASA_CORRECCION_ALTA } from '@/lib/metricasIa';
import { UMBRAL_CONFIANZA_BAJA, UMBRAL_DIFERENCIA_PESO } from '@/lib/revisionIa';

export type HelpId = 'dashboard' | 'deportistas' | 'validacion' | 'catalogo' | 'revision-cola' | 'revision-metricas' | 'antropometrias';

export interface HelpSeccion {
  titulo: string;
  /** Párrafos de texto. */
  texto?: string[];
  /** Lista con viñetas. */
  lista?: string[];
  /** Lista numerada (pasos). */
  pasos?: string[];
}

export interface HelpContent {
  titulo: string;
  secciones: HelpSeccion[];
  glosario?: Array<{ termino: string; definicion: string }>;
}

/** "Ejemplo para la IA" (en la base, `candidato_ejemplo`): mismo nombre y mismo texto en la guía, en la tarjeta y en el modal. */
export const EJEMPLO_IA_TITULO = 'Ejemplo para la IA';
export const EJEMPLO_IA_AYUDA =
  'Marcá un caso cuando sea un error claro y típico de la IA, fácil de explicar (por ejemplo, una empanada de pollo que tomó por una de carne). Marcarlo no cambia nada por sí solo: deja el caso señalado para que más adelante el equipo elija algunos y los sume como ejemplos en las instrucciones que recibe la IA.';

/** 0,6 → "60 %". */
const porcentaje = (x: number) => `${Math.round(x * 100)} %`;

const CUMPLIMIENTO = {
  termino: 'Cumplimiento',
  definicion:
    'De las 4 comidas principales (desayuno, almuerzo, merienda y cena), el porcentaje que el deportista registró en la semana actual, sobre las que ya debería haber cargado hasta hoy. La semana va de lunes a hoy.',
};

export const HELP: Record<HelpId, HelpContent> = {
  dashboard: {
    titulo: 'Dashboard',
    secciones: [
      {
        titulo: 'Qué es',
        texto: [
          'Un resumen de la cohorte de deportistas UCC registrados en NutriScan: cuántos son, cómo se reparten por deporte y sexo, y cuánto vienen cargando sus comidas esta semana.',
        ],
      },
      {
        titulo: 'Para qué sirve',
        texto: [
          'Para tener una mirada general de la cohorte y ver rápido si la carga de datos viene floja, antes de entrar al detalle de cada deportista.',
        ],
      },
      {
        titulo: 'Cómo se usa',
        lista: [
          'Las tarjetas de arriba muestran los totales: deportistas registrados, básquet y hockey, cumplimiento promedio y femenino y masculino.',
          '"Distribución por deporte" muestra cuántos deportistas hay de cada deporte.',
          '"Cumplimiento de carga de datos" compara el cumplimiento promedio por deporte y por sexo.',
          '"Top 5" ordena a los deportistas que más cumplieron esta semana.',
          'Para ver a una persona en detalle, andá a Deportistas.',
        ],
      },
    ],
    glosario: [CUMPLIMIENTO],
  },

  deportistas: {
    titulo: 'Deportistas',
    secciones: [
      {
        titulo: 'Qué es',
        texto: [
          'La lista de todos los deportistas UCC registrados, con su deporte, carrera, año de ingreso y cumplimiento de carga de esta semana.',
        ],
      },
      {
        titulo: 'Para qué sirve',
        texto: ['Para encontrar a un deportista, ver su ficha completa y descargar un informe en Excel de las personas que elijas.'],
      },
      {
        titulo: 'Cómo se usa',
        pasos: [
          'Buscá por nombre, apellido o email, o filtrá por unidad académica, carrera, año de ingreso o deporte. "Limpiar" saca todos los filtros.',
          'Tocá una fila o "Ver detalle" para abrir la ficha: datos académicos y físicos, valoración psicológica, comidas de la semana e histórico reciente.',
          'Marcá las casillas de quienes quieras incluir (la de arriba selecciona a todos los que se ven con los filtros) y tocá "Descargar informe" para bajar el Excel.',
        ],
      },
    ],
    glosario: [CUMPLIMIENTO],
  },

  validacion: {
    titulo: 'Validación de alimentos',
    secciones: [
      {
        titulo: 'Qué es',
        texto: [
          'La cola de alimentos que los deportistas registraron y que no estaban en el catálogo. Cada uno puede estar Pendiente, Validado o Descartado.',
        ],
      },
      {
        titulo: 'Para qué sirve',
        texto: [
          'Para que el equipo revise los valores nutricionales de esos alimentos y deje un dato confiable. Al validar uno, los registros de los deportistas que lo cargaron se actualizan con esos valores.',
        ],
      },
      {
        titulo: 'Cómo se usa',
        pasos: [
          'Filtrá por estado (arranca en Pendientes) o buscá por nombre, y ordená por fecha o por cantidad de ocurrencias.',
          'Tocá "Revisar" para abrir el alimento.',
          'Revisá el nombre y elegí de dónde salen los valores por 100 g: IA (la estimación de Gemini), Del catálogo (combinando alimentos del catálogo) o A mano (cargando vos los cuatro valores).',
          'Guardá un borrador, o tocá Validar o Descartar. Validar y descartar piden una confirmación.',
        ],
      },
    ],
    glosario: [
      { termino: 'Ocurrencias', definicion: 'Cuántas veces los deportistas registraron ese alimento.' },
      { termino: 'Por 100 g', definicion: 'Los valores nutricionales (kcal, proteínas, carbohidratos y grasas) se cargan siempre cada 100 gramos del alimento.' },
    ],
  },

  catalogo: {
    titulo: 'Catálogo de alimentos',
    secciones: [
      {
        titulo: 'Qué es',
        texto: [
          'Los mismos alimentos que ven los deportistas cuando cargan una comida: los de SARA2 y ANMAT, más los que crearon ellos mismos. Se suman los alimentos propios que cargó el equipo. Es solo de consulta: desde acá no se edita nada.',
        ],
      },
      {
        titulo: 'Para qué sirve',
        texto: [
          'Para revisar qué hay en el catálogo y con qué valores por 100 g, y para ver qué alimentos nuevos crearon los deportistas, incluso antes de que se validen.',
        ],
      },
      {
        titulo: 'Cómo se usa',
        pasos: [
          'Elegí el origen: Todos, SARA2, ANMAT, Creados por usuarios o Propios. En "Todos" la lista va en ese orden: primero los propios y los creados por usuarios, después SARA2 y ANMAT, y cada grupo ordenado por nombre.',
          'Buscá por nombre (sin importar mayúsculas ni tildes). En los de ANMAT también se busca en la marca y la denominación.',
          'En "Creados por usuarios" podés ver solo los validados o los que todavía están sin validar.',
          'Tocá "Detalle" para ver todos los valores. En los creados por usuarios y en los propios, "Ver en Validación" te lleva a esa entrada de la cola.',
        ],
      },
    ],
    glosario: [
      { termino: 'Por 100 g', definicion: 'Los valores nutricionales (kcal, proteínas, carbohidratos y grasas) son siempre cada 100 gramos del alimento.' },
      { termino: 'Sin validar', definicion: 'Alimento que creó un deportista y que el equipo todavía no revisó. Los valores que se muestran (con asterisco) son la estimación de la IA, y pueden cambiar al validarlo. Los descartados no aparecen en el catálogo.' },
      { termino: 'Creado por', definicion: 'En los alimentos creados por usuarios, quien lo cargó primero. En los propios, quien del equipo lo creó.' },
      { termino: 'Propios', definicion: 'Alimentos que cargó el equipo de nutrición a partir de una entrada de Validación. No entran al reconocimiento automático de la IA: el equipo los usa a mano o como ingredientes de otros alimentos.' },
    ],
  },

  'revision-cola': {
    titulo: 'Revisión de IA · Cola de revisión',
    secciones: [
      {
        titulo: 'Qué es',
        texto: [
          'Acá están las detecciones de la IA que conviene revisar a mano. Cada tarjeta es un alimento de una foto que sacó un deportista, con lo que dijo la IA y lo que dejó el deportista al confirmar.',
        ],
      },
      {
        titulo: 'Por qué aparece un ítem (puede tener más de un motivo)',
        lista: [
          `Confianza baja: la IA no estaba segura (confianza menor a ${porcentaje(UMBRAL_CONFIANZA_BAJA)}).`,
          'Cambio de alimento: el deportista reemplazó el alimento que detectó la IA.',
          `Corrección de peso: el deportista cambió el peso en más de ${porcentaje(UMBRAL_DIFERENCIA_PESO)}.`,
          'Ítem quitado: la IA detectó algo que no estaba en el plato y el deportista lo quitó. Es el caso más grave.',
        ],
      },
      {
        titulo: 'Cómo se usa',
        pasos: [
          'Mirá la foto: el círculo marca qué alimento se está evaluando.',
          'Si lo que dejó el deportista es correcto, tocá Confirmar.',
          'Si no, tocá Corregir: para el alimento y para el peso elegí entre mantener lo del deportista o ingresar el valor que creés correcto. Si el deportista quitó el ítem, elegís si estaba en el plato (restaurar) o no (mantener quitado).',
          `Si el caso es un buen ejemplo de error de la IA, marcalo como ${EJEMPLO_IA_TITULO} (el control con la estrella; el ícono "?" explica qué significa).`,
          'Con el filtro Estado podés ver lo ya revisado y cómo quedó cada corrección (lo que dijo la IA, lo que dejó el deportista y lo que corrigió el equipo). Si hace falta corregir de nuevo, tocá Reabrir.',
        ],
      },
      {
        titulo: 'Para qué sirve',
        texto: [
          'Lo que confirmás o corregís queda como dato validado por el equipo de nutrición y alimenta las Métricas. Así se ve dónde se equivoca la IA y qué conviene mejorar.',
        ],
      },
    ],
    glosario: [
      {
        termino: EJEMPLO_IA_TITULO,
        definicion: EJEMPLO_IA_AYUDA,
      },
    ],
  },

  antropometrias: {
    titulo: 'Antropometrías',
    secciones: [
      {
        titulo: 'Qué es',
        texto: [
          'Las mediciones antropométricas de los deportistas registrados y de los pacientes que se cargan a mano: un informe con la composición corporal en 5 masas, el somatotipo y el gasto energético.',
        ],
      },
      {
        titulo: 'Para qué sirve',
        texto: [
          'Para cargar las 25 variables de una medición (peso, talla, diámetros, perímetros y pliegues, con 2 o 3 series cada una) y obtener el informe, y para seguir cómo cambia cada paciente mes a mes.',
        ],
      },
      {
        titulo: 'Cómo se usa',
        pasos: [
          'Buscá a la persona por nombre o filtrá por origen. Si no está, tocá "Agregar paciente": solo se pueden registrar mayores de 18 años.',
          'Abrí su ficha y tocá "Nueva medición". La carga se guarda sola como borrador y la podés retomar después.',
          'El informe solo se genera con las 25 variables completas. El % de error de cada variable es informativo: no bloquea nada.',
          'Cada paciente puede tener hasta 12 mediciones (una por mes). Si editás una medición vieja, el informe se recalcula.',
        ],
      },
    ],
    glosario: [
      {
        termino: 'Masa ósea de referencia',
        definicion:
          'Desde los 21 años la masa ósea no cambia: se calcula en la primera medición y se reutiliza en las siguientes.',
      },
    ],
  },

  'revision-metricas': {
    titulo: 'Revisión de IA · Métricas',
    secciones: [
      {
        titulo: 'Qué es',
        texto: ['Un resumen de cuánto y cómo se corrigen las detecciones de la IA, para decidir dónde conviene mejorar.'],
      },
      {
        titulo: 'Cómo leerlo',
        lista: [
          'Alimentos más corregidos: por alimento, el % de veces que se cambió el nombre (la IA no lo reconoció bien), el % de veces que se cambió el peso (la IA estimó mal la cantidad) y el % de veces que se quitó. Son problemas distintos.',
          `Confianza vs. corrección: cada punto es un alimento. La zona roja marca los alimentos donde la IA estaba segura (confianza de ${porcentaje(UMBRAL_CONFIANZA_ALTA)} o más) y se equivocó igual (corregidos en ${porcentaje(UMBRAL_TASA_CORRECCION_ALTA)} o más de las veces).`,
          'Evolución por versión de prompt: compara el error de peso entre versiones de las instrucciones de la IA, para saber si un cambio realmente ayudó.',
          'Alimentos no detectados: los que los deportistas tuvieron que agregar a mano porque la IA no los vio.',
        ],
      },
      {
        titulo: 'Cómo se usa',
        texto: [
          'Filtrá por fechas, vajilla o versión de prompt. Empezá por el ranking para ver qué alimentos fallan más y por qué (nombre o peso). Con pocas detecciones los porcentajes no son confiables: mirá siempre la columna Detecciones. Con "Descargar resumen (.md)" bajás un archivo con estos mismos datos (con los filtros que tengas puestos), el prompt actual y casos concretos, para pasárselo a una IA que proponga mejoras al prompt.',
        ],
      },
      {
        titulo: 'Para qué sirve',
        texto: [
          'Para decidir qué hacer: qué alimentos necesitan más ejemplos en las instrucciones de la IA, o si alguno tiene un error sistemático (por ejemplo, estima siempre de menos) que convenga compensar.',
        ],
      },
    ],
  },
};
