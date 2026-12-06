#!/usr/bin/env bash
# =====================================================================
# PHILLIS TOUCH — generate the campaign images with Higgsfield
# ---------------------------------------------------------------------
# Requires the Higgsfield CLI (`higgsfield auth login`) and credits.
# Each image costs ~1 credit at the settings below (GPT Image 2.6,
# 1k, medium quality). 17 images ≈ 17 credits.
#
#   bash scripts/generate-images.sh            # generate every missing slot
#   bash scripts/generate-images.sh service-gel  # one slot only
#
# Existing files are skipped, so you can re-run safely. Delete a file
# to regenerate it. The site picks images up automatically by filename.
# =====================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="public/images"
MODEL="gpt_image_2_6"
QUALITY="${QUALITY:-medium}"

STYLE="Luxury editorial beauty photography for a premium nail studio in Ghana. Soft diffused studio window light, warm ivory and blush pink colour grading, champagne-gold accents, shallow depth of field, medium format camera, 100mm macro lens, high-end beauty magazine aesthetic. Anatomically correct hands: exactly five fingers per hand, natural knuckles, realistic skin texture with subtle pores, natural cuticles, perfectly shaped undistorted nails. Rich deep brown skin tone. No text, no logos, no watermark."

declare -a SLOTS=(
  "service-gel|4:5|Close-up of an elegant hand receiving a glossy sheer nude-pink gel manicure on natural short almond nails, a nail technician's gloved hand holding a fine brush applying the final top coat, small blush ceramic dish nearby, ivory towel."
  "service-acrylic|4:5|Long sculpted coffin-shaped acrylic nail extensions in creamy milky white, hand posed gracefully against blush pink satin, a champagne-gold nail file lying diagonally in soft focus."
  "service-french|4:5|Classic modern French tip nails, medium square-oval shape, soft pink base with crisp thin white tips, hand holding a single pale pink rose stem on a warm ivory linen background."
  "service-ombre|4:5|Soft baby-boomer ombre nails fading from blush pink at the cuticle to milky white at the tips, long almond shape, both hands gently overlapping on rose-tinted silk."
  "service-chrome|4:5|Luminous pearl chrome nail finish with a mirror-like iridescent glaze on medium almond nails, hand tilted to catch the light, against a champagne and blush gradient backdrop."
  "service-3d-art|4:5|Delicate 3D nail art: tiny sculpted white and blush acrylic roses with fine gold leaf on two accent nails, nude pink base on the other nails, macro close-up, hand resting on ivory satin."
  "service-pedicure|4:5|Luxury pedicure: elegant feet with glossy blush pink gel toenails resting on a plush ivory towel beside a shallow ceramic bowl of water with floating pink rose petals, spa atmosphere."
  "service-manicure|4:5|Manicure in progress: nail technician gently shaping natural nails with a champagne-gold cuticle pusher, client's hand resting on a soft blush cushion, clean minimalist studio table."
  "service-refill|4:5|Nail refill service: technician carefully filling the regrowth area of a nude acrylic set with a fine brush, focused macro detail, warm ivory workspace, soft blush accessories."
  "gallery-french|3:4|Editorial overhead shot of a hand with micro French tips on short natural nails, holding a delicate champagne-gold ring on blush paper."
  "gallery-chrome|1:1|Macro close-up of silvery-pink chrome nails with a soft glazed-donut sheen, fingertips touching a pearl."
  "gallery-ombre|3:4|Hand with long oval nude-to-white ombre nails lightly touching a pale pink rose in full bloom."
  "gallery-3d-art|3:4|Minimal 3D floral nail art with tiny pearl and blush sculpted petals on milky nails, extreme macro, ivory background."
  "gallery-rhinestones|1:1|Nude almond nails with tiny hand-placed crystal rhinestones near the cuticles, sparkling softly, hand on blush satin."
  "gallery-manicure|16:9|Wide editorial composition: two hands with fresh glossy nude manicures resting on folded ivory linen, a small vase of blush roses and a champagne-gold nail file arranged minimally, generous negative space."
  "gallery-pedicure|16:9|Wide editorial shot of feet with soft pink pedicure on an ivory marble ledge, scattered pink rose petals, warm morning light."
  "about-still-life|4:5|Minimal luxury beauty still life without hands: blush pink satin fabric folds, a few pale pink roses, three nail polish bottles in nude, blush and milky white, champagne-gold nail tools, soft shadows, ivory background."
  "about-detail|1:1|Extreme macro of a single perfectly finished nude-pink gel nail with flawless cuticle and glossy reflection, soft blush background."
)

ONLY="${1:-}"
mkdir -p "$OUT"
for entry in "${SLOTS[@]}"; do
  IFS='|' read -r slot ratio prompt <<< "$entry"
  [[ -n "$ONLY" && "$ONLY" != "$slot" ]] && continue
  if [[ -f "$OUT/$slot.jpg" ]]; then echo "✓ $slot (exists)"; continue; fi
  echo "→ generating $slot ($ratio)…"
  url=$(higgsfield generate create "$MODEL" --aspect_ratio "$ratio" --quality "$QUALITY" --output_format jpeg \
        --prompt "$prompt $STYLE" --wait --wait-timeout 15m | grep -Eo 'https://[^ ]+\.(jpe?g|png|webp)' | head -1)
  if [[ -z "$url" ]]; then echo "✗ $slot failed"; continue; fi
  curl -fsSL -o "$OUT/$slot.jpg" "$url" && echo "✓ $slot saved"
done
echo "Done. Review each image for hand/nail accuracy before publishing."
