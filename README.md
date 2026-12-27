# La ferme de Grapeseed — version Netlify

Application statique + Netlify Functions + Netlify Database (PostgreSQL).

## Pré-requis
- Compte Netlify sur un forfait à crédits (Free inclut 300 crédits/mois ; la base active consomme des crédits).
- Node.js 20.12.2+ et Netlify CLI 26+.
- Projet connecté à un dépôt Git.

## Installation recommandée
1. Décompressez ce dossier et ouvrez-le dans un terminal.
2. Exécutez `npm install`.
3. Exécutez `npx netlify login`, puis `npx netlify link` pour relier le site Netlify.
4. Exécutez `npx netlify database init` si nécessaire. Cette commande installe/active `@netlify/database` et configure les migrations. Le fichier SQL fourni est déjà placé dans `netlify/database/migrations/`.
5. Dans Netlify > Site configuration > Environment variables, ajoutez :
   - `ADMIN_PASSWORD` : mot de passe administrateur long et unique.
   - `SESSION_SECRET` : secret aléatoire long (32 octets minimum).
   Définissez-les avec le scope Functions. Ne mettez jamais ces valeurs dans le code.
6. Lancez `npx netlify dev` pour tester localement. Netlify démarre une base locale de développement.
7. Poussez le dossier dans Git et déployez sur Netlify. La nouvelle migration `20261227000200_correction_log.sql` ajoute uniquement le journal des corrections ; elle ne supprime ni ne réinitialise les tables existantes.
8. Après le déploiement, connectez-vous comme administrateur et ouvrez l’onglet « Corrections ».

## Fonctions
- Connexion administrateur (cookie HttpOnly, Secure, SameSite=Strict, expiration 8 h).
- 10 fiches de fermiers précréées et modifiables.
- Apports manuels et import CSV.
- Catalogue de 15 produits et prix modifiables.
- Stocks individuels et globaux.
- Commandes multi-produits, contrôle du stock, transactions SQL.
- Déduction au prorata des stocks disponibles de chaque fermier.
- Chiffre d'affaires de chaque ligne réparti à parts égales entre les fermiers dont le stock a été consommé.
- Historique des consommations et des parts de CA.
- Rubrique Corrections réservée à l’administrateur : modification des quantités d’apports et des lignes de commandes.
- Recalcul transactionnel des stocks, allocations, parts de chiffre d’affaires et totaux de commande après correction.
- Journal des corrections (ancienne valeur, nouvelle valeur, date et motif).

## CSV
Fichier UTF-8 séparé par `;`, en-tête : `employe;produit;quantite`.
Les noms doivent correspondre aux fiches et au catalogue.

## Notes de sécurité
- Un seul compte administrateur partagé : ne pas réutiliser un mot de passe personnel.
- `SESSION_SECRET` et `ADMIN_PASSWORD` doivent rester dans les variables d'environnement Netlify.
- Le cookie est signé côté serveur et n'est pas accessible au JavaScript.
- Pour une vraie mise en production, prévoir une fonction d'export/sauvegarde et une procédure de rotation des secrets.
- Les deploy previews Netlify Database ont leur propre branche isolée ; elles ne modifient pas la base production.


## Version avec comptes encodeurs (2026-12-27)

- Connexion administrateur : identifiant `admin` (ou champ identifiant vide) et variable `ADMIN_PASSWORD`.
- Comptes encodeurs créés depuis le menu **Utilisateurs** de l'administrateur. Mot de passe minimum 8 caractères.
- Les encodeurs peuvent consulter le tableau de bord et les stocks, enregistrer/importer des apports, et corriger uniquement les apports qu'ils ont eux-mêmes créés. Ils ne peuvent ni gérer les fermiers, ni passer des commandes, ni consulter l'historique des ventes ou les tarifs.
- Les droits sont vérifiés dans la fonction serveur, pas seulement dans l'interface.

### ATTENTION : remise à zéro
La migration `20261227000400_reset_and_users.sql` vide volontairement les données métier (apports, stocks, commandes, allocations, journal de correction, fermiers, produits et anciens comptes encodeurs), réinitialise les identifiants, puis recrée les 10 fermiers et les 15 produits initiaux. Elle ne modifie pas les variables d'environnement. Elle est destinée à cette installation neuve et ne doit pas être rejouée sur une base contenant des données à conserver.
