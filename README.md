# Cartographie RMFP - version DSFR / RGAA

Site statique de consultation de la cartographie RMFP avec :

- shell DSFR local vendore dans `dsfr/`
- navigation HTML accessible pour l'usage conforme
- vue graphique horizontale SVG/D3 synchronisee avec la navigation HTML
- recherche sur les familles metiers proposees et les libelles metiers proposes
- pages reglementaires RGAA

## Points clefs

- source de donnees unique : `data/rmfp-data.json`
- source Excel versionnee : `data/Correspondance RMFP.xlsx`
- aucun framework
- aucun build step
- D3 charge localement depuis `vendor/d3.min.js`
- PDF exposes par liens standards `ouvrir` et `telecharger`
- la vue HTML reste la reference pour l'accessibilite ; le SVG est une visualisation secondaire

## Structure

```text
.
|-- accessibilite/
|   `-- index.html
|-- data/
|   |-- Correspondance RMFP.xlsx
|   `-- rmfp-data.json
|-- dsfr/
|-- mentions-legales/
|   `-- index.html
|-- pdf/
|   `-- sample.pdf
|-- plan-actions/
|   `-- index.html
|-- plan-du-site/
|   `-- index.html
|-- schema-pluriannuel/
|   `-- index.html
|-- scripts/
|   `-- convert_excel_to_json.py
|-- vendor/
|   `-- d3.min.js
|-- index.html
|-- script.js
|-- styles.css
`-- README.md
```

## Donnees

Le referentiel actif repose sur deux niveaux :

1. `Famille metier proposee`
2. `Libelle metier propose`

Le convertisseur `scripts/convert_excel_to_json.py` :

- privilegie la feuille `TCD` quand elle expose ces deux colonnes
- gere aussi l'ancien format a quatre niveaux en repli
- regenere `data/rmfp-data.json`

Le JSON publie contient toujours :

- `tree`
- `records`
- `fallbackPdf`
- `file_pdf`

Avec le nouveau classeur, les enregistrements exposent en plus :

- `famille_metiers_proposee`
- `libelle_metier_propose`
- `code_metier_ingres`

## Regeneration du JSON

Depuis la racine du projet :

```bash
python scripts/convert_excel_to_json.py
```

Par defaut, le script lit `data/Correspondance RMFP.xlsx` et ecrit `data/rmfp-data.json`.

## Lancer le site en local

Le JSON est charge via HTTP. Il faut donc lancer un serveur local, par exemple :

```bash
python -m http.server 8000
```

Puis ouvrir :

```text
http://localhost:8000
```

## Pages disponibles

- `/`
- `/accessibilite/`
- `/schema-pluriannuel/`
- `/plan-actions/`
- `/plan-du-site/`
- `/mentions-legales/`

## Accessibilite

La page `accessibilite/` publie l'etat initial :

- `Accessibilite : non conforme`

Important :

- les pages reglementaires contiennent encore des zones `[A COMPLETER AVANT PUBLICATION]`
- les PDF lies depuis la cartographie ne sont pas inclus dans la premiere declaration
- un audit RGAA complet reste a conduire avant publication officielle

## Publication

Avant toute mise en ligne officielle, il faut au minimum :

1. completer les mentions legales
2. completer le schema pluriannuel
3. completer le plan d'actions
4. renseigner le vrai contact accessibilite
5. auditer le site web
6. qualifier les PDF ou fournir une alternative accessible
