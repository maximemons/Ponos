import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.0/firebase-app.js";
import { getAuth, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/11.0.0/firebase-auth.js";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from "https://www.gstatic.com/firebasejs/11.0.0/firebase-firestore.js";

// La clé "apiKey" d'une app web Firebase identifie le projet, elle ne protège rien :
// la protection des données repose sur les règles Firestore (voir firestore.rules).
export const firebaseConfig = {
  apiKey: "AIzaSyDmzRym1w_qc_VGneylLwkkesZKpLN60d0",
  authDomain: "ponos-cc582.firebaseapp.com",
  projectId: "ponos-cc582",
  storageBucket: "ponos-cc582.firebasestorage.app",
  messagingSenderId: "441343983712",
  appId: "1:441343983712:web:9aed8f91a112ca86b84305"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = "fr";

// Cache local persistant : le carnet reste lisible (et modifiable) sans réseau.
// Il est effacé à la déconnexion (voir app.js), pour ne rien laisser sur un appareil partagé.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });
