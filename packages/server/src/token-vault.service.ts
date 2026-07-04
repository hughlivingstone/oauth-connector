import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  EncryptedTokenEnvelopePayload,
  EnvelopeKeyProvider,
  OAuthTokenPayload,
  decryptTokenPayloadEnvelope,
  encryptTokenPayloadEnvelope
} from "@oauth-vault/crypto";
import { Prisma, TokenVersion } from "@prisma/client";
import { AuditService } from "./audit.service";
import { createEnvelopeKeyProvider } from "./envelope-key-provider";
import { PrismaService } from "./prisma.service";

type PrismaTx = Prisma.TransactionClient;

@Injectable()
export class TokenVaultService {
  private readonly keyProvider: EnvelopeKeyProvider;

  constructor(
    @Inject(ConfigService)
    config: ConfigService,
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService
  ) {
    this.keyProvider = createEnvelopeKeyProvider(config);
  }

  async writeNewVersion(input: {
    tenantId: string;
    connectionId: string;
    integrationKey: string;
    providerKey: string;
    payload: OAuthTokenPayload;
    expiresAt?: Date;
  }): Promise<TokenVersion> {
    const tokenVersion = await this.prisma.$transaction((tx) =>
      this.writeNewVersionTx(tx, input)
    );
    await this.audit.write({
      tenantId: input.tenantId,
      actorType: "system",
      eventType: "token.encrypted",
      connectionId: input.connectionId,
      metadata: {
        integrationKey: input.integrationKey,
        providerKey: input.providerKey,
        tokenVersion: tokenVersion.version,
        expiresAt: input.expiresAt?.toISOString()
      }
    });
    return tokenVersion;
  }

  async writeNewVersionTx(
    tx: PrismaTx,
    input: {
      tenantId: string;
      connectionId: string;
      integrationKey: string;
      providerKey: string;
      payload: OAuthTokenPayload;
      expiresAt?: Date;
    }
  ): Promise<TokenVersion> {
    const latest = await tx.tokenVersion.aggregate({
      where: { connectionId: input.connectionId },
      _max: { version: true }
    });
    const nextVersion = (latest._max.version ?? 0) + 1;
    const encrypted = await encryptTokenPayloadEnvelope(input.payload, this.keyProvider, {
      tenantId: input.tenantId,
      connectionId: input.connectionId,
      integrationKey: input.integrationKey,
      providerKey: input.providerKey,
      tokenVersion: nextVersion
    });

    await tx.tokenVersion.updateMany({
      where: { connectionId: input.connectionId, current: true },
      data: { current: false }
    });

    return tx.tokenVersion.create({
      data: {
        tenantId: input.tenantId,
        connectionId: input.connectionId,
        integrationKey: input.integrationKey,
        providerKey: input.providerKey,
        version: nextVersion,
        current: true,
        algorithm: encrypted.algorithm,
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        authTag: encrypted.authTag,
        aad: encrypted.aad,
        encryptionFormatVersion: encrypted.formatVersion,
        keyProvider: encrypted.encryptedDataKey.keyProvider,
        keyId: encrypted.encryptedDataKey.keyId,
        keyAlgorithm: encrypted.encryptedDataKey.keyAlgorithm,
        encryptedDataKey: encrypted.encryptedDataKey.ciphertext,
        encryptedDataKeyNonce: encrypted.encryptedDataKey.nonce,
        encryptedDataKeyAuthTag: encrypted.encryptedDataKey.authTag,
        keyAad: encrypted.encryptedDataKey.aad,
        expiresAt: input.expiresAt
      }
    });
  }

  async decryptCurrentToken(input: {
    tenantId: string;
    connectionId: string;
    integrationKey: string;
    providerKey: string;
  }): Promise<{ payload: OAuthTokenPayload; tokenVersion: TokenVersion }> {
    const tokenVersion = await this.prisma.tokenVersion.findFirst({
      where: {
        tenantId: input.tenantId,
        connectionId: input.connectionId,
        integrationKey: input.integrationKey,
        providerKey: input.providerKey,
        current: true
      }
    });
    if (!tokenVersion) {
      throw new NotFoundException("Token version not found");
    }

    const payload = await this.decryptTokenVersion(tokenVersion);
    await this.audit.write({
      tenantId: input.tenantId,
      actorType: "broker",
      eventType: "token.decrypted",
      connectionId: input.connectionId,
      metadata: {
        integrationKey: input.integrationKey,
        providerKey: input.providerKey,
        tokenVersion: tokenVersion.version
      }
    });
    return { payload, tokenVersion };
  }

  decryptTokenVersion(tokenVersion: TokenVersion): Promise<OAuthTokenPayload> {
    return decryptTokenPayloadEnvelope(toEncryptedTokenPayload(tokenVersion), this.keyProvider, {
      tenantId: tokenVersion.tenantId,
      connectionId: tokenVersion.connectionId,
      integrationKey: tokenVersion.integrationKey,
      providerKey: tokenVersion.providerKey,
      tokenVersion: tokenVersion.version
    });
  }
}

function toEncryptedTokenPayload(tokenVersion: TokenVersion): EncryptedTokenEnvelopePayload {
  return {
    algorithm: tokenVersion.algorithm as EncryptedTokenEnvelopePayload["algorithm"],
    ciphertext: tokenVersion.ciphertext,
    nonce: tokenVersion.nonce,
    authTag: tokenVersion.authTag,
    aad: tokenVersion.aad,
    formatVersion:
      tokenVersion.encryptionFormatVersion as EncryptedTokenEnvelopePayload["formatVersion"],
    encryptedDataKey: {
      keyProvider: tokenVersion.keyProvider,
      keyId: tokenVersion.keyId,
      keyAlgorithm: tokenVersion.keyAlgorithm,
      ciphertext: tokenVersion.encryptedDataKey,
      nonce: tokenVersion.encryptedDataKeyNonce ?? undefined,
      authTag: tokenVersion.encryptedDataKeyAuthTag ?? undefined,
      aad: tokenVersion.keyAad
    }
  };
}
