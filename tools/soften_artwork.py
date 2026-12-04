"""Soft-vintage colour pass for the Daytripping artwork.

Reads the production WebP files in dist/assets/ (which were exported from the PNG
originals in artwork-originals/) and rewrites them with a calmer palette:
vermilion -> dusty rose, bright teal/green -> slate blue, ochre -> sand, plus a
gentle global desaturation and a lifted black point (a faded-print look).
Browns (mushrooms, wood, stone) and alpha channels are left alone.

Run once from the repo root:  python3 tools/soften_artwork.py
The script is NOT idempotent: it expects the un-softened exports. To re-run it,
re-export the WebP files from artwork-originals/ first (see notes/).
"""
from PIL import Image
import numpy as np, sys
def rgb2hsv(a):
    r,g,b=a[...,0],a[...,1],a[...,2]
    mx=a.max(-1); mn=a.min(-1); d=mx-mn
    h=np.zeros_like(mx); m=d>1e-6
    rc=(mx==r)&m; gc=(mx==g)&m&~rc; bc=m&~rc&~gc
    h[rc]=((g-b)[rc]/d[rc])%6; h[gc]=(b-r)[gc]/d[gc]+2; h[bc]=(r-g)[bc]/d[bc]+4
    s=np.where(mx>1e-6,d/np.maximum(mx,1e-6),0)
    return h/6.0,s,mx
def hsv2rgb(h,s,v):
    i=np.floor(h*6).astype(int)%6; f=h*6-np.floor(h*6)
    p=v*(1-s); q=v*(1-f*s); t=v*(1-(1-f)*s)
    r=np.choose(i,[v,q,p,p,t,v]); g=np.choose(i,[t,v,v,q,p,p]); b=np.choose(i,[p,p,t,v,v,q])
    return np.stack([r,g,b],-1)
def sstep(x,a,b):
    t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def tone(im, sat=0.74, fade=0.08):
    a=np.asarray(im.convert('RGB')).astype(np.float32)/255
    h,s,v=rgb2hsv(a)
    # strong reds/vermilion -> dusty rose (leave browns/mushrooms: they sit at hue>0.06 or low saturation)
    red=((h<0.05)|(h>0.96)).astype(np.float32)*sstep(s,0.5,0.72)
    hs=np.where(h>0.5,h-1,h)               # wrap so small negatives work
    hs=hs-0.028*red; s=s*(1-0.22*red)
    h=hs%1.0
    # ochre/yellow-orange -> softer sand
    och=sstep(h,0.07,0.10)*(1-sstep(h,0.16,0.19))
    s=s*(1-0.20*och)
    # greens & teals -> slate/dusty blue
    gm=sstep(h,0.20,0.27)*(1-sstep(h,0.50,0.58))
    h=h+0.05*gm; s=s*(1-0.18*gm)
    s=s*sat
    out=hsv2rgb(h%1.0,np.clip(s,0,1),v)
    out=out*(1-fade)+fade*np.array([0.94,0.91,0.86])
    return Image.fromarray((np.clip(out,0,1)*255).astype('uint8'))

ASSETS='dist/assets/'
JOBS={ # file -> (target size or None)
    'journey.webp':None,'kitchen.webp':None,'stickers.webp':None,
    'journey-inline.webp':None,'kitchen-inline.webp':None,'stickers-inline.webp':None,
}
def process(name):
    im=Image.open(ASSETS+name)
    alpha=im.getchannel('A') if im.mode=='RGBA' else None
    out=tone(im)
    if alpha is not None: out.putalpha(alpha)
    out.save(ASSETS+name,'WEBP',quality=84,method=6)
    print(name,im.size,'->',out.size)
if __name__=='__main__':
    for n in JOBS: process(n)
