#!/usr/bin/env bash
# Run from the repository root with an empty output directory.
set -euo pipefail
out="${1:?Provide an output directory}"
mkdir -p "$out/privacidade"
cp assets/images/icon.png docs/privacy/style.css "$out/privacidade/"

render() {
  local lang=$1 source=$2 file=$3 title
  title=$(head -1 "$source" | sed 's/^# //')
  if grep -Eq 'PREENCHER|FILL IN' "$source"; then
    echo "Unfinished policy in $source" >&2
    exit 1
  fi
  {
    cat <<HTML
<!doctype html>
<html lang="$lang">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>$title</title>
  <link rel="icon" href="icon.png">
  <link rel="stylesheet" href="style.css">
</head>
<body>
<main>
<img src="icon.png" width="60" height="60" alt="">
HTML
    sed -e 's|(privacy-policy.en.md)|(en.html)|g' -e 's|(privacy-policy.md)|(index.html)|g' "$source" |
      npx --yes marked@18.4.1
    echo '</main></body></html>'
  } > "$out/privacidade/$file"
}

render pt-BR docs/privacy-policy.md index.html
render en docs/privacy-policy.en.md en.html

# Keep the redirect relative to the project path, including in an extracted ZIP.
cat > "$out/index.html" <<'HTML'
<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="refresh" content="0; url=privacidade/index.html">
  <title>Política de privacidade do Vacinas do Pet</title>
</head>
<body>
  <a href="privacidade/index.html">Abrir a política de privacidade do Vacinas do Pet</a>
</body>
</html>
HTML
