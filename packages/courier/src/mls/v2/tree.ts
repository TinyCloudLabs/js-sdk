// The members a published GroupInfo names, for a device that reads the room from outside. The bytes are the
// `ratchet_tree` extension of RFC 9420 (12.4.3.3): `optional<Node> ratchet_tree<V>`, with blank nodes at the end left out.
import {sha256} from '@noble/hashes/sha2.js'

const MAX_NODES=4096
const dec=new TextDecoder('utf-8',{fatal:true})
export interface TreeLeaf{index:number;identity:string;key:Uint8Array}
type Node={leaf?:TreeLeaf;/** The node as it is hashed, without its type. */raw:Uint8Array}

function varint(n:number){
  if(n<64)return [n]
  if(n<16384)return [0x40|(n>>8),n&0xff]
  return [0x80|(n>>>24)&0x3f,(n>>>16)&0xff,(n>>>8)&0xff,n&0xff]
}
function reader(b:Uint8Array){
  let o=0
  const take=(n:number)=>{if(o+n>b.length)throw new Error('truncated tree');o+=n;return b.subarray(o-n,o)}
  const u8=()=>take(1)[0]!
  const length=()=>{
    const first=u8(),size=first>>6
    if(size===3)throw new Error('malformed length')
    let n=first&0x3f
    for(let i=1;i<1<<size;i++)n=n*256+u8()
    if(varint(n).length!==1<<size)throw new Error('length is not in its shortest form')
    return n
  }
  return {take,u8,vec:()=>take(length()),at:()=>o,end:()=>o===b.length,slice:(from:number)=>b.subarray(from,o)}
}
type Reader=ReturnType<typeof reader>

function readLeaf(r:Reader,index:number):TreeLeaf{
  r.vec()                                        // encryption_key
  const key=r.vec()                              // signature_key
  if(r.u8()!==0||r.u8()!==1)throw new Error('not a basic credential')
  const identity=dec.decode(r.vec())
  for(let i=0;i<5;i++)r.vec()                    // capabilities
  const source=r.u8()
  if(source===1)r.take(16)                       // key_package: lifetime
  else if(source===3)r.vec()                     // commit: parent_hash
  else if(source!==2)throw new Error('malformed leaf source')
  r.vec();r.vec()                                // extensions, signature
  return {index,identity,key}
}
function readNodes(bytes:Uint8Array):(Node|undefined)[]{
  const outer=reader(bytes),r=reader(outer.vec())
  if(!outer.end())throw new Error('trailing bytes')
  const nodes:(Node|undefined)[]=[]
  while(!r.end()){
    if(nodes.length>=MAX_NODES)throw new Error('tree is too large')
    const present=r.u8()
    if(present===0){nodes.push(undefined);continue}
    const leaf=nodes.length%2===0
    if(present!==1||r.u8()!==(leaf?1:2))throw new Error('malformed node')
    const from=r.at()
    if(leaf){const l=readLeaf(r,nodes.length/2);nodes.push({leaf:l,raw:r.slice(from)})}
    else{r.vec();r.vec();r.vec();nodes.push({raw:r.slice(from)})}
  }
  if(nodes.length&&!nodes[nodes.length-1])throw new Error('blank nodes at the end')
  return nodes
}
/** The tree hash of RFC 9420 (7.8) over the nodes as they were published. */
function treeHash(nodes:(Node|undefined)[]):Uint8Array{
  let width=1
  while(2*width-1<nodes.length)width*=2
  const over=(...parts:(Uint8Array|number[])[])=>{const h=sha256.create();for(const p of parts)h.update(p instanceof Uint8Array?p:Uint8Array.from(p));return h.digest()}
  const hash=(x:number,half:number):Uint8Array=>{
    const node=nodes[x],body=node?[[1],node.raw]:[[0]]
    if(half===0){const i=x/2;return over([1,i>>>24,(i>>>16)&0xff,(i>>>8)&0xff,i&0xff],...body)}
    const left=hash(x-half,half>>1),right=hash(x+half,half>>1)
    return over([2],...body,varint(left.length),left,varint(right.length),right)
  }
  return hash(width-1,width>>1)
}
/** The leaves of a published ratchet tree, or undefined when the bytes are not the tree that `expected` is the hash of. */
export function publishedLeaves(tree:Uint8Array,expected:Uint8Array):TreeLeaf[]|undefined{
  try{
    const nodes=readNodes(tree),hash=treeHash(nodes)
    if(!nodes.length||hash.length!==expected.length||!hash.every((b,i)=>b===expected[i]))return undefined
    return nodes.flatMap(n=>n?.leaf?[n.leaf]:[])
  }catch{return undefined}
}
