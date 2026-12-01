/* ============================================================
   EVER — Configuration
   ------------------------------------------------------------
   Ce fichier est public : il part sur GitHub Pages et n'importé
   qui peut le lire. On n'y met donc QUE des valeurs publiables.

   - SUPABASE_URL et SUPABASE_ANON_KEY sont concues pour être
     publiques. Ce qui protège les données, c'est le RLS active
     dans sql/schema.sql, pas le secret de la clé.

   - La clé Gemini n'est PAS ici. Une clé d'API Google posée dans
     un dépôt public est lisible par tout le monde et le quota se
     vide en quelques heures. Elle vit côté serveur, dans la
     fonction edge sql/edge/ever-ai.ts (voir geminiProxyUrl plus
     bas). Une clé personnelle reste possible dans Réglages : elle
     reste alors sur l'appareil.
   ============================================================ */
window.EVER_CONFIG = {
  supabaseUrl:     'https://qjxeimsinxqvlodsusww.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFqeGVpbXNpbnhxdmxvZHN1c3d3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc2NzY1NzksImV4cCI6MjEwMzI1MjU3OX0.I9igzeqpZlmMryY8qh4ttuXT8OflBP2rVhBy6LFJ6RQ',

  /* EVER vit dans son propre schéma Postgres, à côté de WALLET, dans
     le même projet. Les deux applications ne peuvent pas se marcher
     dessus : aucune table n'est partagée, seul le compte l'est. */
  supabaseSchema:  'ever',

  /* Serveur IA d'EVER (sql/edge/ever-ai.ts). La clé Gemini vit
     côté serveur : l'IA marche sans rien coller dans Réglages. Une
     clé personnelle, si elle est saisie, passe devant, et le
     serveur reprend la main si elle est refusée. */
  geminiProxyUrl:  'https://qjxeimsinxqvlodsusww.supabase.co/functions/v1/ever-ai',

  /* Modèles Gemini : NE PAS figer ici.
     L'application interroge Google au premier appel, classe ce qui
     existe vraiment, et garde une liste ordonnée en cache pendant
     une semaine. Ces deux valeurs ne servent que de dernier recours
     si la liste est injoignable — Google retire des modèles sans
     préavis, et c'est exactement ce qui a cassé l'IA la première
     fois : gemini-2.0-flash avait disparu. */
  geminiTextModel:   'gemini-2.5-flash',
  geminiImageModel:  'gemini-2.5-flash-image',

  /* Sources de données ouvertes, sans clé. */
  weatherApi:  'https://api.open-meteo.com/v1/forecast',
  geocodeApi:  'https://geocoding-api.open-meteo.com/v1/search',
  foodApi:     'https://world.openfoodfacts.org/api/v2',

  appName:    'EVER',
  appVersion: '12.0.0'
};
