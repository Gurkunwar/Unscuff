# Draws the paper grain: python3 scripts/paper.py src/styles/paper.png. For more or less grain, change A and B below.
# Seamless paper tile, 384px drawn at 256: a mesh of fine fibres and a light grain. Black and white specks with low alpha, so one file suits both themes.
import random,struct,sys,zlib,math
N=384; random.seed(7)
def noise(step):
    n=N//step; g=[[random.gauss(0,1) for _ in range(n)] for _ in range(n)]
    s=lambda t:t*t*(3-2*t); o=[]
    for y in range(N):
        j,v=divmod(y,step); v=s(v/step); r=[]
        for x in range(N):
            i,u=divmod(x,step); u=s(u/step); a,b=g[j],g[(j+1)%n]; k=(i+1)%n
            r.append((a[i]*(1-u)+a[k]*u)*(1-v)+(b[i]*(1-u)+b[k]*u)*v)
        o.append(r)
    return o
soft,w=noise(2),noise(1)
f=[[.34*soft[y][x]+.3*w[y][x] for x in range(N)] for y in range(N)]
def dot(x,y,k):  # spread over four pixels, so a fibre is a smooth line
    i,j=math.floor(x),math.floor(y); u,v=x-i,y-j
    for a,b,q in ((0,0,(1-u)*(1-v)),(1,0,u*(1-v)),(0,1,(1-u)*v),(1,1,u*v)): f[(j+b)%N][(i+a)%N]+=k*q
# Paper is pressed fibres: a mesh of many faint ones, and a few you can pick out.
for many,strong,length in ((3000,.6,(6,20)),(130,1.05,(12,34))):
    for _ in range(many):
        x,y,d=random.uniform(0,N),random.uniform(0,N),random.uniform(0,math.tau); k=random.choice((-1,1))*strong*random.uniform(.5,1); t=random.uniform(-.03,.03)
        for _ in range(random.randint(*length)): dot(x,y,k); x+=math.cos(d); y+=math.sin(d); d+=t
sd=math.sqrt(sum(v*v for r in f for v in r)/N/N); f=[[v/sd for v in r] for r in f]
# How strong each step is, out of 255: dark specks (seen on light paper), then light specks (seen on dark paper).
A=[0,2,5,8,11,15,20,26]
B=[0,1,3,5,7,10,13,17]
pal=[(0,0,0,q) for q in A]+[(255,255,255,q) for q in B]
def idx(v): return min(7,int(abs(v)*2.6))+(8 if v>0 else 0)
raw=b''.join(b'\0'+bytes(idx(r[x])<<4|idx(r[x+1]) for x in range(0,N,2)) for r in f)
ch=lambda t,d: struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d))
open(sys.argv[1],'wb').write(b'\x89PNG\r\n\x1a\n'+ch(b'IHDR',struct.pack('>IIBBBBB',N,N,4,3,0,0,0))+ch(b'PLTE',b''.join(bytes(p[:3]) for p in pal))+ch(b'tRNS',bytes(p[3] for p in pal))+ch(b'IDAT',zlib.compress(raw,9))+ch(b'IEND',b''))
