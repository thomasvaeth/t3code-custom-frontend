# Links the team skills that were turned on into the folders where agents look for skills, removes
# the links of those that were turned off, and saves what the Skills page has to remember.
#
# What to do is in T3CODE_SKILLS_0, T3CODE_SKILLS_1, and so on, because one variable of a terminal
# in T3 Code holds at most 8,192 characters. Joined, each line starts with one of these words:
#   dir     a folder where agents look for skills
#   team    a team's whole folder
#   link    a team skill to link
#   unlink  a team skill, or a team's whole folder, that no link may point into anymore
#   save    the contents of skills.json
#
# It ends with 2, before it changes anything, if something else already has a skill's name.
set -uf
LC_ALL=C
export LC_ALL
IFS='
'

todo=
i=0
while eval "part=\${T3CODE_SKILLS_$i-}" && [ -n "$part" ]; do
  todo=$todo$part
  i=$((i + 1))
done
lines() { printf '%s\n' "$todo" | sed -n "s/^$1 //p"; }
dirs=$(lines dir)
teams=$(lines team)
added=$(lines link)
removed=$(lines unlink)

# Whether $1, a folder or a link to one, really is in one of the folders in $2. A link that leads to
# no folder goes by its text, unless ".." or another link on the way leads elsewhere.
is_in() {
  # The dot keeps a newline at the end of a name.
  real=$(cd "$1" 2>/dev/null && pwd -P && echo .) || real=$(readlink "$1" && echo .)
  real=${real%??}
  case $real/ in */../*) return 1 ;; esac
  part=$real
  while [ "$part" != "${part%/*}" ]; do
    [ -L "$part" ] && return 1
    part=${part%/*}
  done
  for folder in $2; do
    case $real/ in "$folder"/*) return 0 ;; esac
  done
  return 1
}

# Whether $1 is a link into one of the folders in $2. The links that a team's repo has of its own
# don't count. They're in here when someone linked its whole skills folder.
leads_into() {
  [ -L "$1" ] && is_in "$1" "$2" || return 1
  for team in $teams; do
    is_in "${1%/*}" "$team" && is_in "$1" "$team" && return 1
  done
  return 0
}

# Whether a new link can have the place of $1. A skill that moved in its repo leaves a dead one.
is_free() { leads_into "$1" "$removed" || { [ ! -e "$1" ] && leads_into "$1" "$teams"; }; }

for dir in $dirs; do
  for skill in $added; do
    link=$dir/${skill##*/}
    [ -L "$link" ] || [ -e "$link" ] || continue
    [ "$link" -ef "$skill" ] || is_free "$link" || exit 2
  done
done

for dir in $dirs; do
  for link in $(find "$dir/" -maxdepth 1 -type l 2>/dev/null); do
    if leads_into "$link" "$removed"; then rm "$link" || exit 1; fi
  done
done

for dir in $dirs; do
  for skill in $added; do
    link=$dir/${skill##*/}
    [ "$link" -ef "$skill" ] && continue
    if is_free "$link"; then rm "$link" || exit 1; fi
    mkdir -p "$dir" && ln -s "$skill" "$link" || exit 1
  done
done

# Last, so that a folder only leaves the page once its links are gone.
saved=$(lines save)
[ -n "$saved" ] || exit 0
file=$HOME/.config/t3code-custom-frontend/skills.json
mkdir -p "${file%/*}" && printf '%s\n' "$saved" >"$file.$$" && mv "$file.$$" "$file" || exit 1
