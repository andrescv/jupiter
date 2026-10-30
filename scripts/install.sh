#!/bin/sh
# Installs the Jupiter CLI from the latest GitHub release.
#   curl -fsSL https://raw.githubusercontent.com/andrescv/jupiter/main/scripts/install.sh | sh
# Environment:
#   JUPITER_INSTALL  install directory (default: $HOME/.local/bin)
#   JUPITER_VERSION  tag to install, e.g. v4.0.0 (default: latest)
set -eu

repo="andrescv/jupiter"
install_dir="${JUPITER_INSTALL:-$HOME/.local/bin}"

os=$(uname -s)
case "$os" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  *)
    echo "jupiter: unsupported operating system: $os (download a release from https://github.com/$repo/releases)" >&2
    exit 1
    ;;
esac

arch=$(uname -m)
case "$arch" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *)
    echo "jupiter: unsupported architecture: $arch" >&2
    exit 1
    ;;
esac

asset="jupiter-$os-$arch"
if [ -n "${JUPITER_VERSION:-}" ]; then
  url="https://github.com/$repo/releases/download/$JUPITER_VERSION/$asset"
else
  url="https://github.com/$repo/releases/latest/download/$asset"
fi

tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT

echo "Downloading $url"
if command -v curl >/dev/null 2>&1; then
  curl -fsSL "$url" -o "$tmp"
elif command -v wget >/dev/null 2>&1; then
  wget -qO "$tmp" "$url"
else
  echo "jupiter: curl or wget is required" >&2
  exit 1
fi

mkdir -p "$install_dir"
target="$install_dir/jupiter"
mv "$tmp" "$target"
chmod +x "$target"
trap - EXIT

echo "Installed $("$target" --version 2>/dev/null || echo jupiter) to $target"
case ":$PATH:" in
  *":$install_dir:"*) ;;
  *)
    echo
    echo "Add $install_dir to your PATH, for example:"
    echo "  export PATH=\"$install_dir:\$PATH\""
    ;;
esac
