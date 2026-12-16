#!/usr/bin/env bash
# Run as a repository administrator with gh authenticated. No secrets in arguments.
set -euo pipefail
repo=mike840609/knowledge-hub
description='A self-hosted knowledge base for humans and AI agents. Write Markdown notes, connect ideas with backlinks, sync folders, and review AI-generated documents.'
topics=(
  knowledge-management knowledge-base note-taking markdown markdown-editor
  self-hosted personal-knowledge-management pkm wiki second-brain
  notion-alternative obsidian-alternative collaboration backlinks
  ai-agents claude-code nextjs typescript opencode
)
if [[ ${1:-} != --apply ]]; then
  printf 'About: %s\nEnable private vulnerability reporting and Discussions\nTopics: %s\nRun with --apply to update %s.\n' "$description" "${topics[*]}" "$repo"
  exit 0
fi
# The topics endpoint replaces the entire list. Never silently drop a new topic.
existing=$(gh api "repos/$repo/topics" --jq '.names[]')
while read -r topic; do
  if [[ -n "$topic" && " ${topics[*]} " != *" $topic "* ]]; then
    echo "Review existing topic before replacing the list: $topic" >&2
    exit 1
  fi
done <<< "$existing"
args=()
for topic in "${topics[@]}"; do args+=(-f "names[]=$topic"); done
gh api -X PUT "repos/$repo/topics" "${args[@]}" --jq '.names'
gh api -X PATCH "repos/$repo" -f description="$description" --jq '.description'
gh api -X PUT "repos/$repo/private-vulnerability-reporting"
gh api -X PATCH "repos/$repo" -F has_discussions=true --jq '.has_discussions'
gh api "repos/$repo/private-vulnerability-reporting" --jq '.enabled' | grep -qx true
gh api "repos/$repo" --jq '.has_discussions' | grep -qx true
gh api "repos/$repo" --jq '.description' | grep -Fxq "$description"
actual=$(gh api "repos/$repo/topics" --jq '.names[]' | sort)
[[ "$actual" == "$(printf '%s\n' "${topics[@]}" | sort)" ]]
echo "Verified the description, topics, private reporting and Discussions."
