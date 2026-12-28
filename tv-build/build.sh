#!/bin/bash
# ./build.sh          → quran3d-tv.apk      ./build.sh debug → quran3d-tv-debug.apk (page can be inspected)
set -e; cd "$(dirname "$0")"
S=~/Android/Sdk; B=$S/build-tools/34.0.0; P=$S/platforms/android-33/android.jar
# My own key when ~/.config/quran3d-tv/key.properties names one (storeFile, storePassword, keyAlias, keyPassword), otherwise the usual Android debug key.
C=~/.config/quran3d-tv/key.properties; KS=~/.android/debug.keystore; AL=androiddebugkey; export SP=android KP=android
get() { sed -nE "s/^$1 *= *//p" "$C" | tr -d '\r'; }
[ -f "$C" ] && { KS=$(get storeFile); AL=$(get keyAlias); SP=$(get storePassword); KP=$(get keyPassword); }
N=quran3d-tv; X=; [ "$1" = debug ] && N=$N-debug && X=--debug-mode
O=$(mktemp -d); trap 'rm -rf "$O"' EXIT
$B/aapt2 compile --dir res -o $O/res.zip
$B/aapt2 link $X -o $O/a.apk -I $P --manifest AndroidManifest.xml $O/res.zip
javac -nowarn -source 8 -target 8 -bootclasspath $P -cp $B/core-lambda-stubs.jar -d $O/c $(find src -name '*.java')
$B/d8 --release --min-api 26 --lib $P --output $O $(find $O/c -name '*.class')
(cd $O && zip -q a.apk classes.dex)
$B/zipalign -f 4 $O/a.apk $O/b.apk
$B/apksigner sign --ks "$KS" --ks-key-alias "$AL" --ks-pass env:SP --key-pass env:KP --out $N.apk $O/b.apk
$B/apksigner verify $N.apk; rm -f $N.apk.idsig; ls -l $N.apk
