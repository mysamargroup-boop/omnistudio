# Claude Code Autonomous Video Editing Engine: Google Flow to Cinematic Reel

Complete open-source workflow, prompt, and timeline blueprint for autonomously editing raw AI-generated footage (Google Flow / Veo) into luxury beat-synced 9:16 vertical wedding reels.

## Included Files
- Claude_Code_Autonomous_Video_Editing_Master_Guide.pdf: Complete step-by-step PDF architectural guide.
- Claude_Code_Autonomous_AI_Reel_Kit.zip: Full bundle of scripts, blueprints, and prompt.
- make_reel.py: Core frame-by-frame rendering engine with optical flow slow-motion and rembg cutout wipes.
- 	imeline_orange.json: 13-shot master timeline blueprint locked in musical beats (95.7 BPM).
- nalyze.py: Video ingestion, frame-rate probing, and contact sheet generator.
- it_speeds.py: Range-limiter script to ensure zero-flash cuts across clips.
- HOW_WE_EDIT_REELS_WITH_CLAUDE.md: Full Hindi/English engineering documentation.

## Master Architectural Prompt
`	ext
D:\YT Explain\wedding_reels\orange_reel
In orange dress clips ko Kesariya song ke saath edit karo.
Hook desaturated rakho, drop pe rose arch turn aur
multi-layer 6-strip transitions ke saath timeline banao.
Har cut ko 95.7 BPM beat grid par lock karo.
Model ke peeche twirl cutout wipe aur warm sunset Kesar grade inject karo.
Final render headless FFmpeg se -14 LUFS broadcast standard par output karo.
`

## Quick Start
`ash
pip install librosa opencv-python pillow rembg numpy scipy
python make_reel.py --timeline=timeline_orange.json --out=Samar_Orange_Kesariya_Reel_1080p.mp4
`
