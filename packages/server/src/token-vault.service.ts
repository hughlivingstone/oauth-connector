import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  EncryptedTokenPayload,
  OAuthTokenPayload,
  decryptTokenPayload,
  encryptTokenPayload,
  normalizeAes256Key
} from "@oauth-vault/crypto";
import { Prisma, TokenVersion } from "@prisma/client";
import { AuditService } from "./audit.service";
import { PrismaService } from "./prisma.service";

type PrismaTx = Prisma.TransactionClient;

@Injectable()
export class TokenVaultService {
  private readonly key: Buffer;

  constructor(
    @Inject(ConfigService)
    config: ConfigService,
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService
  ) {
    this.key = normalizeAes256Key(config.get<string>("TOKEN_ENCRYPTION_KEY"));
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
    const encrypted = encryptTokenPayload(input.payload, this.key, {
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

    const payload = this.decryptTokenVersion(tokenVersion);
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

  decryptTokenVersion(tokenVersion: TokenVersion): OAuthTokenPayload {
    return decryptTokenPayload(toEncryptedTokenPayload(tokenVersion), this.key, {
      tenantId: tokenVersion.tenantId,
      connectionId: tokenVersion.connectionId,
      integrationKey: tokenVersion.integrationKey,
      providerKey: tokenVersion.providerKey,
      tokenVersion: tokenVersion.version
    });
  }
}

function toEncryptedTokenPayload(tokenVersion: TokenVersion): EncryptedTokenPayload {
  return {
    algorithm: tokenVersion.algorithm as EncryptedTokenPayload["algorithm"],
    ciphertext: tokenVersion.ciphertext,
    nonce: tokenVersion.nonce,
    authTag: tokenVersion.authTag,
    aad: tokenVersion.aad
  };
}
