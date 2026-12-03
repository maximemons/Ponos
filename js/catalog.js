// Catalogue de départ : douleurs, blessures, cycle et autres.
// Copié dans le compte à la première connexion ; ensuite tout se modifie ou se supprime librement.
// "Restaurer les éléments de base" (Ma liste) remet seulement ceux qui manquent.

export const KINDS = {
  douleur: { label: "Douleurs", one: "Douleur", icon: "bolt" },
  blessure: { label: "Blessures", one: "Blessure", icon: "bandage" },
  cycle: { label: "Cycle", one: "Cycle", icon: "droplet" },
  autre: { label: "Autres", one: "Autre", icon: "notes-medical" }
};
export const KIND_ORDER = ["douleur", "blessure", "cycle", "autre"];

// Encres du carnet (la valeur réelle vient du CSS : --ink-<clé>, claire ou sombre)
export const COLORS = {
  encre: "Encre bleue",
  violette: "Violette",
  bordeaux: "Bordeaux",
  rose: "Rose",
  rouille: "Rouille",
  ocre: "Ocre",
  sapin: "Sapin",
  sepia: "Sépia",
  ardoise: "Ardoise"
};

export const ICONS = [
  "brain", "face-tired", "face-dizzy", "head-side-virus", "user-injured", "person-walking-with-cane",
  "bone", "tooth", "eye", "ear-listen", "lungs", "heart-pulse", "hand", "hand-back-fist",
  "circle-dot", "crutch", "bandage", "x-ray", "person-running", "dumbbell", "fire", "droplet",
  "moon", "seedling", "temperature-high", "hand-dots", "bed", "pills", "syringe", "virus",
  "bolt", "notes-medical", "star-of-life", "spa", "snowflake", "sun"
];

export const DEFAULT_TYPES = [
  // Douleurs
  { key: "migraine", name: "Migraine", kind: "douleur", icon: "brain", color: "violette",
    symptoms: ["Aura", "Nausées", "Sensibilité à la lumière", "Sensibilité au bruit", "Vertiges", "Douleur pulsatile", "Un seul côté"] },
  { key: "cephalee", name: "Mal de tête", kind: "douleur", icon: "face-tired", color: "encre",
    symptoms: ["Tempes", "Front", "Nuque", "Sensation de pression", "Fatigue", "Yeux"] },
  { key: "dos", name: "Mal de dos", kind: "douleur", icon: "person-walking-with-cane", color: "sepia",
    symptoms: ["Lombaires", "Dorsales", "Sciatique", "Raideur", "Blocage", "Irradie dans la jambe"] },
  { key: "nuque", name: "Douleur cervicale", kind: "douleur", icon: "user-injured", color: "ardoise",
    symptoms: ["Torticolis", "Raideur", "Irradie dans l’épaule", "Maux de tête associés"] },
  { key: "articulaire", name: "Douleur articulaire", kind: "douleur", icon: "bone", color: "ocre",
    symptoms: ["Genou", "Épaule", "Poignet", "Hanche", "Cheville", "Gonflement", "Raideur matinale"] },
  { key: "ventre", name: "Mal de ventre", kind: "douleur", icon: "circle-dot", color: "sapin",
    symptoms: ["Ballonnements", "Crampes", "Nausées", "Brûlures d’estomac", "Transit perturbé"] },
  { key: "dents", name: "Mal de dents", kind: "douleur", icon: "tooth", color: "encre",
    symptoms: ["Sensible au froid", "Sensible au chaud", "Gencive gonflée", "Mâchoire"] },

  // Blessures
  { key: "entorse", name: "Entorse", kind: "blessure", icon: "crutch", color: "rouille",
    symptoms: ["Gonflement", "Hématome", "Instabilité", "Difficulté à marcher", "Strapping", "Glace"] },
  { key: "tendinite", name: "Tendinite", kind: "blessure", icon: "person-running", color: "ocre",
    symptoms: ["Douleur à l’effort", "Raideur", "Craquements", "Gonflement", "Repos"] },
  { key: "contusion", name: "Bleu / Contusion", kind: "blessure", icon: "hand-back-fist", color: "violette",
    symptoms: ["Hématome", "Gonflement", "Douloureux au toucher"] },
  { key: "plaie", name: "Coupure / Plaie", kind: "blessure", icon: "bandage", color: "bordeaux",
    symptoms: ["Saignement", "Points de suture", "Rougeur", "Chaleur", "Écoulement", "Pansement changé"] },
  { key: "brulure", name: "Brûlure", kind: "blessure", icon: "fire", color: "rouille",
    symptoms: ["Rougeur", "Cloque", "Suintement", "Démangeaisons", "Pansement changé"] },
  { key: "fracture", name: "Fracture", kind: "blessure", icon: "x-ray", color: "ardoise",
    symptoms: ["Plâtre", "Attelle", "Gonflement", "Rééducation", "Radio de contrôle"] },
  { key: "claquage", name: "Élongation / Claquage", kind: "blessure", icon: "dumbbell", color: "sepia",
    symptoms: ["Douleur vive", "Hématome", "Contracture", "Arrêt du sport"] },

  // Cycle
  { key: "regles", name: "Règles", kind: "cycle", icon: "droplet", color: "bordeaux",
    symptoms: ["Crampes", "Ballonnements", "Fatigue", "Maux de tête", "Douleurs lombaires", "Seins sensibles", "Humeur changeante"] },
  { key: "spm", name: "Syndrome prémenstruel", kind: "cycle", icon: "moon", color: "rose",
    symptoms: ["Irritabilité", "Fatigue", "Fringales", "Acné", "Seins sensibles", "Ballonnements"] },
  { key: "ovulation", name: "Douleur d’ovulation", kind: "cycle", icon: "seedling", color: "rose",
    symptoms: ["Côté droit", "Côté gauche", "Pertes", "Ballonnements"] },

  // Autres
  { key: "fievre", name: "Fièvre", kind: "autre", icon: "temperature-high", color: "rouille",
    symptoms: ["Frissons", "Courbatures", "Sueurs", "Fatigue", "Toux"] },
  { key: "allergie", name: "Allergie", kind: "autre", icon: "hand-dots", color: "sapin",
    symptoms: ["Éternuements", "Yeux qui piquent", "Plaques", "Démangeaisons", "Nez bouché"] },
  { key: "fatigue", name: "Fatigue", kind: "autre", icon: "bed", color: "ardoise",
    symptoms: ["Somnolence", "Manque d’énergie", "Mauvais sommeil", "Difficulté à se concentrer"] }
];

// Intensité de 0 à 10
export function intensityLabel(n) {
  if (n == null || n === "") return "";
  n = Number(n);
  if (n === 0) return "Aucune douleur";
  if (n <= 3) return "Légère";
  if (n <= 6) return "Modérée";
  if (n <= 8) return "Forte";
  return "Insupportable";
}
export const intensityLevel = n => (n == null ? "none" : n === 0 ? "0" : n <= 3 ? "low" : n <= 6 ? "mid" : n <= 8 ? "high" : "max");

export const FLOWS = [
  ["spotting", "Traces"],
  ["light", "Léger"],
  ["medium", "Moyen"],
  ["heavy", "Abondant"]
];
