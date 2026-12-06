#!/usr/bin/env bash
# Ljudspåret till introfilmen: berättarröst (en replik per kapitel) och musik, mixat och normaliserat.
# Kräver: piper (pip install piper-tts), numpy, ffmpeg med rubberband och libopus, och rösten
# sv_SE-nst-medium från rhasspy/piper-voices på Hugging Face.
#
#   scripts/intro-ljud.sh <röst.onnx>                       # skriver appens ljudfil (Opus)
#   scripts/intro-ljud.sh <röst.onnx> <video.mp4> <ut.mp4>  # lägger dessutom ljudet på en inspelad film
#
# Tiderna måste stämma med SCENES i src/renderer/src/components/intro/IntroVideo.tsx.
set -eu
VOICE=$1; IN=${2:-}; OUT=${3:-}
HERE=$(cd "$(dirname "$0")" && pwd); W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
APP="$HERE/../src/renderer/src/components/intro/intro-ljud.ogg"
START=(0 5.5 14 22 30.5 39 47.5 57.5 65 72)   # kapitlens start i sekunder
DUR=(5.5 8.5 8 8.5 8.5 8.5 10 7.5 7 6)
OFF=(0.45 0.45 0.45 0.45 0.45 0.45 0.45 0.45 0.45 1.5)   # när repliken börjar i kapitlet
TOTAL=78; LOGO_HIT=72.75                     # filmens längd; när logotypen landar i sista kapitlet
python3 "$HERE/intro-music.py" "$W/music.wav" $TOTAL $LOGO_HIT
i=0; in=""; f=""
while IFS= read -r line; do
  j=$i; i=$((i+1))
  echo "$line" | piper -m "$VOICE" -f "$W/raw$i.wav" --length-scale 0.95 --sentence-silence 0.2 --noise-scale 0.5 2>/dev/null
  len=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$W/raw$i.wav")
  tempo=$(python3 -c "print(max(1.0, min(1.1, $len / (${DUR[$j]} - ${OFF[$j]} - 0.3))))")   # repliken ska rymmas i kapitlet
  # Djupare röst: sänk tonhöjden men behåll formanterna, lite mer bas och kompression.
  ffmpeg -v error -y -i "$W/raw$i.wav" -af "rubberband=pitch=0.88:tempo=$tempo:formant=preserved,silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,bass=g=3:f=110,acompressor=threshold=-18dB:ratio=3:attack=5:release=120" -ar 44100 -ac 1 "$W/v$i.wav"
  in="$in -i $W/v$i.wav"; f="$f[$i:a]adelay=$(python3 -c "print(int((${START[$j]}+${OFF[$j]})*1000))"):all=1[d$i];"
done < "$HERE/intro-repliker.txt"
ins=$(for k in $(seq 1 $i); do printf '[d%d]' $k; done)
ffmpeg -v error -y -i "$W/music.wav" $in -filter_complex "$f${ins}amix=inputs=$i:normalize=0,apad=whole_dur=$TOTAL,aformat=channel_layouts=stereo,aecho=1.0:0.9:35|60:0.1|0.06,asplit=2[vo][sc];[0:a]volume=0.1[m];[m][sc]sidechaincompress=threshold=0.02:ratio=3:attack=80:release=900[md];[md][vo]amix=inputs=2:normalize=0,atrim=0:$TOTAL[out]" -map "[out]" -ar 48000 -c:a pcm_f32le "$W/pre.wav"
I=$(ffmpeg -i "$W/pre.wav" -af ebur128 -f null - 2>&1 | grep -A1 "Integrated loudness" | grep -o "I: *[-0-9.]*" | tail -1 | grep -o "[-0-9.]*$")
ffmpeg -v error -y -i "$W/pre.wav" -af "volume=$(python3 -c "print(-16 - ($I))")dB,alimiter=limit=0.84:level=false" -c:a pcm_s16le "$W/mix.wav"
ffmpeg -v error -y -i "$W/mix.wav" -c:a libopus -b:a 64k -map_metadata -1 "$APP"
echo "Appens ljud: $APP"
if [ -n "$IN" ]; then
  ffmpeg -v error -y -i "$IN" -i "$W/mix.wav" -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart "$OUT"
  echo "Film: $OUT"
fi
