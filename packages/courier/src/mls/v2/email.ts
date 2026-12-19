// Offline check of a stored email credential, for person invites that name an email.
import {emailProofRequirement, verifyStoredEmailProof, type StoredEmailProofRecord} from '@tinycloud/node-sdk/credentials'
import {credentialRequirementDigest} from '@tinycloud/sdk-core'
import type {EmailProofVerifier} from './invite.js'

type StoredVerifier=typeof verifyStoredEmailProof
const isRecord=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x)

/** A verifier that accepts a stored email credential held by the joining device or by the key bound to it. */
export function createEmailProofVerifier(verifyStored:StoredVerifier=verifyStoredEmailProof):EmailProofVerifier{
  return async({record,email,holderDid,sessionDid,now})=>{
    if(!isRecord(record)||typeof record.issuedAt!=='string')return false
    const req=emailProofRequirement(email)
    const reqDigest=await credentialRequirementDigest(req)
    if(typeof record.requirementDigest==='string'&&record.requirementDigest!==reqDigest)return false
    const recExpires=Date.parse(String(record.expiresAt??''))
    if(!Number.isFinite(recExpires)||recExpires<=now)return false
    for(const candidateDid of new Set([holderDid,sessionDid].filter(d=>typeof d==='string'&&d.length>0))){
      try{
        const verified=await verifyStored({record:record as unknown as StoredEmailProofRecord,requirement:req,holderDid:candidateDid,now:new Date(now)})
        if(String(verified.claims?.email??'').trim().toLowerCase()===email.trim().toLowerCase())return true
      }catch{/* try the other holder, or fail closed */}
    }
    return false
  }
}
export const defaultEmailProofVerifier:EmailProofVerifier=createEmailProofVerifier(verifyStoredEmailProof)
