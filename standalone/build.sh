#!/usr/bin/env bash
# 编译并打包成 .app。不需要 Xcode，只要命令行工具。
set -euo pipefail
NAME="DSHChat"
APP="${APP_DIR:-$HOME/Applications}/$NAME.app"
cd "$(dirname "$0")"

swiftc -O -o "$NAME" Sources/main.swift \
  -framework Cocoa -framework WebKit -framework Carbon

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$NAME" "$APP/Contents/MacOS/$NAME"
cp Resources/chat.html "$APP/Contents/Resources/chat.html"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>io.github.yourname.dshchat</string>
  <key>CFBundleExecutable</key><string>$NAME</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST

codesign --force --deep --sign - "$APP"
echo "已生成 $APP"
echo "运行：open \"$APP\""
