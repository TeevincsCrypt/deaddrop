// Local development / E2E only: builds Zama's official MockFhevmInstance (@fhevm/mock-utils)
// against a `hardhat node` running the FHEVM mock coprocessor. It implements the same
// interface as the relayer SDK instance, so the app code path is identical to Sepolia.
import { contracts, MockFhevmInstance } from "@fhevm/mock-utils";
import { JsonRpcProvider } from "ethers";

type Meta = {
  chainId: number;
  gatewayChainId: number;
  ACLAddress: `0x${string}`;
  KMSVerifierAddress: `0x${string}`;
  InputVerifierAddress: `0x${string}`;
};

export async function createLocalInstance(rpcUrl: string) {
  const provider = new JsonRpcProvider(rpcUrl);
  const meta = (await provider.send("fhevm_relayer_metadata", [])) as Meta;
  const repo = await contracts.FhevmContractsRepository.create(provider, {
    aclContractAddress: meta.ACLAddress,
    kmsContractAddress: meta.KMSVerifierAddress,
  });
  return MockFhevmInstance.create(
    provider,
    provider,
    {
      verifyingContractAddressDecryption: repo.kmsVerifier.gatewayDecryptionAddress,
      verifyingContractAddressInputVerification: repo.inputVerifier.gatewayInputVerificationAddress,
      kmsContractAddress: meta.KMSVerifierAddress,
      inputVerifierContractAddress: meta.InputVerifierAddress,
      aclContractAddress: meta.ACLAddress,
      chainId: meta.chainId,
      gatewayChainId: meta.gatewayChainId,
    },
    {
      inputVerifierProperties: repo.inputVerifier.inputVerifierProperties,
      kmsVerifierProperties: repo.kmsVerifier.kmsVerifierProperties,
    },
  );
}
