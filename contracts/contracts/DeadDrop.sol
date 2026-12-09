// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.24;

import {FHE, ebool, euint8, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title  DEAD DROP — a confidential social-deduction game on Zama FHEVM
/// @notice Four operatives. One Mole. Three missions. One vote.
///
///         Confidential (never public, ACL-protected ciphertexts):
///           - the Mole's seat                     (euint8, contract-only)
///           - each player's role                  (ebool, decryptable by that player only)
///           - each mission action                 (euint8, decryptable by its author only)
///           - each guard's interception report    (ebool, decryptable by that guard only)
///           - each vote                           (euint8, decryptable by its author only)
///
///         Public (by design):
///           - players, codenames, phase, who has submitted (not what)
///           - each mission's aggregate outcome    (KMS-signed public decryption)
///           - the number of votes the Mole received and, at the end, the Mole's seat
///
///         Public decryption is self-relayed: the contract marks a ciphertext as publicly
///         decryptable, anyone fetches the KMS-signed cleartext from the Zama relayer, and
///         submits it back. The contract only accepts it after `FHE.checkSignatures` verifies
///         the KMS threshold signatures. Nobody (players, host, deployer, relayer) can forge
///         an outcome.
contract DeadDrop is ZamaEthereumConfig {
    // ───────────────────────────────────────────────────────────── constants

    uint8 public constant PLAYERS = 4;
    uint8 public constant MISSIONS = 3;
    /// @notice Minimum number of supporting operatives for a mission to be properly staffed.
    uint8 public constant SUPPORT_REQUIRED = 2;
    /// @notice Votes on the Mole needed to unmask them.
    uint8 public constant VOTES_TO_CATCH = 2;
    /// @notice Compromised missions needed for the Mole to win outright.
    uint8 public constant COMPROMISES_TO_WIN = 2;
    uint256 public constant MAX_NAME_LENGTH = 24;
    uint256 public constant MAX_TRANSMISSION_LENGTH = 180;

    // Action codes (encrypted client-side as euint8).
    //   Agents:  SUPPORT (0)  |  PROTECT seat j  (4 + j)
    //   Mole:    SABOTAGE (1) |  BLEND_IN (2)
    // The contract enforces role legality under encryption: an Agent cannot sabotage
    // (anything other than PROTECT counts as SUPPORT), and anything a Mole submits
    // other than SABOTAGE counts as BLEND_IN (which also counts as support).
    uint8 public constant ACTION_SUPPORT = 0;
    uint8 public constant ACTION_SABOTAGE = 1;
    uint8 public constant ACTION_BLEND_IN = 2;
    uint8 public constant ACTION_PROTECT_BASE = 4;

    // Mission outcome codes (the only per-mission value ever decrypted).
    uint8 public constant OUTCOME_SUCCESS = 0;
    uint8 public constant OUTCOME_COMPROMISED = 1;
    uint8 public constant OUTCOME_INTERCEPTED = 2;
    /// @dev Stored outcome value for a mission that has not been revealed yet.
    uint8 public constant OUTCOME_PENDING = 255;
    uint8 public constant SEAT_UNKNOWN = 255;

    // ───────────────────────────────────────────────────────────── types

    enum Phase {
        Lobby, //         waiting for 4 operatives
        Mission, //       collecting encrypted actions for `currentMission`
        MissionReveal, // all actions in; aggregate outcome awaiting KMS-signed reveal
        Voting, //        collecting encrypted votes
        VoteReveal, //    all votes in; vote result + Mole seat awaiting KMS-signed reveal
        Finished,
        Cancelled
    }

    struct Game {
        address host;
        Phase phase;
        bool inviteOnly;
        uint8 playerCount;
        uint8 currentMission;
        uint8 submittedMask; // bit i set when seat i has acted / voted in the current round
        uint8 compromisedCount;
        uint8 moleVotes; // revealed at the end
        uint8 moleSeat; // revealed at the end (SEAT_UNKNOWN before)
        bool agentsWin;
        uint64 createdAt;
        uint64 updatedAt;
        uint64 createdBlock; // lets clients fetch a game's event log cheaply
    }

    // ───────────────────────────────────────────────────────────── storage

    uint256 public gameCount;

    mapping(uint256 => Game) private _games;
    mapping(uint256 => address[4]) private _players;
    mapping(uint256 => string[4]) private _names;
    mapping(uint256 => address[3]) private _invitees;
    /// @dev seat + 1 (0 = not seated)
    mapping(uint256 => mapping(address => uint8)) private _seatPlusOne;
    mapping(uint256 => uint8[3]) private _outcomes;

    /// @dev Encrypted seat of the Mole. Only this contract may compute on it.
    mapping(uint256 => euint8) private _moleSeat;
    /// @dev Encrypted role per seat: true = Mole. Decryptable only by that seat's player.
    mapping(uint256 => ebool[4]) private _isMole;
    /// @dev Encrypted action per mission per seat.
    mapping(uint256 => mapping(uint8 => euint8[4])) private _actions;
    /// @dev Encrypted interception report per mission per seat.
    mapping(uint256 => mapping(uint8 => ebool[4])) private _intel;
    /// @dev Encrypted vote per seat.
    mapping(uint256 => euint8[4]) private _votes;
    /// @dev Ciphertext currently awaiting public decryption (mission outcome or vote tally).
    mapping(uint256 => euint8) private _pendingReveal;

    // ───────────────────────────────────────────────────────────── events
    // No event ever carries a plaintext role, action or vote.

    event GameCreated(uint256 indexed gameId, address indexed host, bool inviteOnly);
    event PlayerJoined(uint256 indexed gameId, address indexed player, uint8 seat, string codename);
    event GameCancelled(uint256 indexed gameId);
    event GameStarted(uint256 indexed gameId);
    event ActionSubmitted(uint256 indexed gameId, uint8 indexed mission, uint8 seat);
    event MissionAwaitingReveal(uint256 indexed gameId, uint8 indexed mission, bytes32 outcomeHandle);
    event MissionResolved(uint256 indexed gameId, uint8 indexed mission, uint8 outcome);
    event VoteCast(uint256 indexed gameId, uint8 seat);
    event VoteAwaitingReveal(uint256 indexed gameId, bytes32 moleVotesHandle, bytes32 moleSeatHandle);
    event GameFinished(uint256 indexed gameId, uint8 moleSeat, uint8 moleVotes, bool agentsWin);
    event Transmission(uint256 indexed gameId, uint8 indexed seat, string message);

    // ───────────────────────────────────────────────────────────── errors

    error GameNotFound();
    error WrongPhase(Phase expected, Phase actual);
    error NotHost();
    error NotPlayer();
    error AlreadyJoined();
    error GameFull();
    error NotInvited();
    error NotEnoughPlayers();
    error AlreadySubmitted();
    error InvalidName();
    error InvalidMessage();
    error InvalidInvitees();

    // ───────────────────────────────────────────────────────────── modifiers

    modifier exists(uint256 gameId) {
        if (gameId == 0 || gameId > gameCount) revert GameNotFound();
        _;
    }

    modifier inPhase(uint256 gameId, Phase phase) {
        Phase actual = _games[gameId].phase;
        if (actual != phase) revert WrongPhase(phase, actual);
        _;
    }

    // ═════════════════════════════════════════════════════════════ LOBBY

    /// @notice Open a new operation. The caller takes seat 0 and becomes host.
    /// @param codename Public display name (1..24 bytes).
    /// @param invitees Either all zero (open room) or exactly three distinct addresses that are
    ///                 the only ones allowed to fill the remaining seats (private room / Solo).
    function createGame(string calldata codename, address[3] calldata invitees) external returns (uint256 gameId) {
        _checkName(codename);
        bool inviteOnly = invitees[0] != address(0) || invitees[1] != address(0) || invitees[2] != address(0);
        if (inviteOnly) {
            for (uint256 i = 0; i < 3; i++) {
                if (invitees[i] == address(0) || invitees[i] == msg.sender) revert InvalidInvitees();
                for (uint256 j = i + 1; j < 3; j++) {
                    if (invitees[i] == invitees[j]) revert InvalidInvitees();
                }
            }
        }

        gameId = ++gameCount;
        Game storage g = _games[gameId];
        g.host = msg.sender;
        g.inviteOnly = inviteOnly;
        g.moleSeat = SEAT_UNKNOWN;
        g.createdAt = uint64(block.timestamp);
        g.createdBlock = uint64(block.number);
        g.updatedAt = uint64(block.timestamp);
        _outcomes[gameId] = [OUTCOME_PENDING, OUTCOME_PENDING, OUTCOME_PENDING];
        if (inviteOnly) _invitees[gameId] = invitees;

        emit GameCreated(gameId, msg.sender, inviteOnly);
        _seat(gameId, msg.sender, codename);
    }

    /// @notice Take a free seat in an operation that is still in the lobby.
    function joinGame(uint256 gameId, string calldata codename) external exists(gameId) inPhase(gameId, Phase.Lobby) {
        _checkName(codename);
        Game storage g = _games[gameId];
        if (_seatPlusOne[gameId][msg.sender] != 0) revert AlreadyJoined();
        if (g.playerCount >= PLAYERS) revert GameFull();
        if (g.inviteOnly) {
            address[3] storage inv = _invitees[gameId];
            if (msg.sender != inv[0] && msg.sender != inv[1] && msg.sender != inv[2]) revert NotInvited();
        }
        _seat(gameId, msg.sender, codename);
    }

    /// @notice The host may abandon an operation that has not started.
    function cancelGame(uint256 gameId) external exists(gameId) inPhase(gameId, Phase.Lobby) {
        if (msg.sender != _games[gameId].host) revert NotHost();
        _games[gameId].phase = Phase.Cancelled;
        _touch(gameId);
        emit GameCancelled(gameId);
    }

    /// @notice Host starts the operation: the Mole is drawn with FHE randomness and each
    ///         operative receives an encrypted role only they can decrypt.
    function startGame(uint256 gameId) external exists(gameId) inPhase(gameId, Phase.Lobby) {
        Game storage g = _games[gameId];
        if (msg.sender != g.host) revert NotHost();
        if (g.playerCount != PLAYERS) revert NotEnoughPlayers();

        // Uniform encrypted seat in [0, 4). The upper bound must be a power of two (4 is).
        // Nobody learns the plaintext: it is produced by the FHE coprocessor.
        euint8 moleSeat = FHE.randEuint8(PLAYERS);
        FHE.allowThis(moleSeat);
        _moleSeat[gameId] = moleSeat;

        address[4] storage players = _players[gameId];
        for (uint8 i = 0; i < PLAYERS; i++) {
            // Exactly one seat evaluates to true, by construction.
            ebool isMole = FHE.eq(moleSeat, i);
            FHE.allowThis(isMole);
            FHE.allow(isMole, players[i]);
            _isMole[gameId][i] = isMole;
        }

        g.phase = Phase.Mission;
        g.currentMission = 0;
        g.submittedMask = 0;
        _touch(gameId);
        emit GameStarted(gameId);
    }

    // ═════════════════════════════════════════════════════════════ MISSIONS

    /// @notice Submit this mission's encrypted action. Cannot be changed once submitted.
    /// @dev The input proof binds the ciphertext to (this contract, msg.sender): a player cannot
    ///      replay another player's ciphertext.
    function submitAction(
        uint256 gameId,
        externalEuint8 encryptedAction,
        bytes calldata inputProof
    ) external exists(gameId) inPhase(gameId, Phase.Mission) {
        Game storage g = _games[gameId];
        uint8 seat = _requireSeat(gameId);
        uint8 bit = uint8(1) << seat;
        if (g.submittedMask & bit != 0) revert AlreadySubmitted();

        euint8 action = FHE.fromExternal(encryptedAction, inputProof);
        FHE.allowThis(action);
        FHE.allow(action, msg.sender); // author can review their own sealed action
        uint8 mission = g.currentMission;
        _actions[gameId][mission][seat] = action;

        g.submittedMask |= bit;
        _touch(gameId);
        emit ActionSubmitted(gameId, mission, seat);

        if (g.submittedMask == 0x0f) {
            _resolveMission(gameId, mission);
        }
    }

    /// @dev Evaluates the mission entirely on ciphertexts. Only the aggregate outcome is
    ///      made publicly decryptable. Runs in constant shape: no branching on encrypted data.
    function _resolveMission(uint256 gameId, uint8 mission) private {
        euint8 moleSeat = _moleSeat[gameId];
        // The PROTECT code that targets the Mole: 4 + moleSeat (still encrypted).
        euint8 guardOnMoleCode = FHE.add(moleSeat, ACTION_PROTECT_BASE);

        ebool sabotage = FHE.asEbool(false);
        ebool guarded = FHE.asEbool(false);
        euint8 support = FHE.asEuint8(0);
        ebool[4] memory guardHit;

        for (uint8 i = 0; i < PLAYERS; i++) {
            (ebool sabotages, ebool staffs, ebool hit) = _evaluateSeat(
                _actions[gameId][mission][i],
                _isMole[gameId][i],
                guardOnMoleCode
            );
            sabotage = FHE.or(sabotage, sabotages);
            support = FHE.add(support, FHE.asEuint8(staffs));
            guardHit[i] = hit;
            guarded = FHE.or(guarded, hit);
        }

        // Private interception reports: guard i learns whether *their* target was the saboteur.
        address[4] storage players = _players[gameId];
        for (uint8 i = 0; i < PLAYERS; i++) {
            ebool report = FHE.and(guardHit[i], sabotage);
            FHE.allowThis(report);
            FHE.allow(report, players[i]);
            _intel[gameId][mission][i] = report;
        }

        ebool intercepted = FHE.and(sabotage, guarded);
        ebool understaffed = FHE.lt(support, SUPPORT_REQUIRED);
        ebool compromised = FHE.or(sabotage, understaffed);
        euint8 outcome = FHE.select(
            intercepted,
            FHE.asEuint8(OUTCOME_INTERCEPTED),
            FHE.select(compromised, FHE.asEuint8(OUTCOME_COMPROMISED), FHE.asEuint8(OUTCOME_SUCCESS))
        );

        FHE.allowThis(outcome);
        FHE.makePubliclyDecryptable(outcome);
        _pendingReveal[gameId] = outcome;

        _games[gameId].phase = Phase.MissionReveal;
        emit MissionAwaitingReveal(gameId, mission, FHE.toBytes32(outcome));
    }

    /// @dev Role-aware interpretation of one sealed action, entirely under encryption.
    ///      Mole:  SABOTAGE sabotages; anything else is BLEND_IN (counts as support).
    ///      Agent: PROTECT(j) guards seat j; anything else is SUPPORT. Agents cannot sabotage.
    /// @return sabotages  this seat is the Mole and chose SABOTAGE
    /// @return staffs     this seat contributes to mission staffing
    /// @return guardHit   this seat is an Agent guarding the Mole's seat
    function _evaluateSeat(
        euint8 action,
        ebool isMole,
        euint8 guardOnMoleCode
    ) private returns (ebool sabotages, ebool staffs, ebool guardHit) {
        ebool isAgent = FHE.not(isMole);
        ebool wantsSabotage = FHE.eq(action, ACTION_SABOTAGE);
        ebool isProtect = FHE.ge(action, ACTION_PROTECT_BASE);

        sabotages = FHE.and(isMole, wantsSabotage);
        staffs = FHE.or(FHE.and(isMole, FHE.not(wantsSabotage)), FHE.and(isAgent, FHE.not(isProtect)));
        guardHit = FHE.and(isAgent, FHE.eq(action, guardOnMoleCode));
    }

    /// @notice Publish the KMS-signed decryption of the pending mission outcome.
    ///         Permissionless: the signatures, not the caller, make it trustworthy.
    /// @param abiEncodedCleartexts `abiEncodedClearValues` from the relayer's publicDecrypt.
    /// @param decryptionProof      `decryptionProof` from the relayer's publicDecrypt.
    function revealMission(
        uint256 gameId,
        bytes calldata abiEncodedCleartexts,
        bytes calldata decryptionProof
    ) external exists(gameId) inPhase(gameId, Phase.MissionReveal) {
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(_pendingReveal[gameId]);
        FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof);
        uint8 outcome = uint8(abi.decode(abiEncodedCleartexts, (uint256)));

        Game storage g = _games[gameId];
        uint8 mission = g.currentMission;
        _outcomes[gameId][mission] = outcome;
        if (outcome == OUTCOME_COMPROMISED) g.compromisedCount++;
        emit MissionResolved(gameId, mission, outcome);

        g.submittedMask = 0;
        if (mission + 1 < MISSIONS) {
            g.currentMission = mission + 1;
            g.phase = Phase.Mission;
        } else {
            g.phase = Phase.Voting;
        }
        _touch(gameId);
    }

    // ═════════════════════════════════════════════════════════════ VOTING

    /// @notice Cast an encrypted accusation: the seat (0..3) you believe is the Mole.
    function castVote(
        uint256 gameId,
        externalEuint8 encryptedSeat,
        bytes calldata inputProof
    ) external exists(gameId) inPhase(gameId, Phase.Voting) {
        Game storage g = _games[gameId];
        uint8 seat = _requireSeat(gameId);
        uint8 bit = uint8(1) << seat;
        if (g.submittedMask & bit != 0) revert AlreadySubmitted();

        euint8 vote = FHE.fromExternal(encryptedSeat, inputProof);
        FHE.allowThis(vote);
        FHE.allow(vote, msg.sender);
        _votes[gameId][seat] = vote;

        g.submittedMask |= bit;
        _touch(gameId);
        emit VoteCast(gameId, seat);

        if (g.submittedMask == 0x0f) {
            _tallyVotes(gameId);
        }
    }

    /// @dev Counts votes landing on the Mole without revealing any ballot or any other tally.
    function _tallyVotes(uint256 gameId) private {
        euint8 moleSeat = _moleSeat[gameId];
        euint8 votesOnMole = FHE.asEuint8(0);
        for (uint8 i = 0; i < PLAYERS; i++) {
            votesOnMole = FHE.add(votesOnMole, FHE.asEuint8(FHE.eq(_votes[gameId][i], moleSeat)));
        }
        FHE.allowThis(votesOnMole);
        FHE.makePubliclyDecryptable(votesOnMole);
        // The operation is over: the Mole's identity is declassified.
        FHE.makePubliclyDecryptable(moleSeat);
        _pendingReveal[gameId] = votesOnMole;

        _games[gameId].phase = Phase.VoteReveal;
        emit VoteAwaitingReveal(gameId, FHE.toBytes32(votesOnMole), FHE.toBytes32(moleSeat));
    }

    /// @notice Publish the KMS-signed decryption of [votesOnMole, moleSeat] and settle the game.
    function revealVerdict(
        uint256 gameId,
        bytes calldata abiEncodedCleartexts,
        bytes calldata decryptionProof
    ) external exists(gameId) inPhase(gameId, Phase.VoteReveal) {
        bytes32[] memory handles = new bytes32[](2);
        handles[0] = FHE.toBytes32(_pendingReveal[gameId]);
        handles[1] = FHE.toBytes32(_moleSeat[gameId]);
        FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof);
        (uint256 votes, uint256 moleSeat) = abi.decode(abiEncodedCleartexts, (uint256, uint256));

        Game storage g = _games[gameId];
        g.moleVotes = uint8(votes);
        g.moleSeat = uint8(moleSeat);
        g.agentsWin = g.moleVotes >= VOTES_TO_CATCH && g.compromisedCount < COMPROMISES_TO_WIN;
        g.phase = Phase.Finished;
        _touch(gameId);
        emit GameFinished(gameId, g.moleSeat, g.moleVotes, g.agentsWin);
    }

    // ═════════════════════════════════════════════════════════════ COMMS

    /// @notice Public, on-the-record transmission to the other operatives.
    function transmit(uint256 gameId, string calldata message) external exists(gameId) {
        Phase p = _games[gameId].phase;
        if (p == Phase.Cancelled || p == Phase.Finished) revert WrongPhase(Phase.Mission, p);
        uint8 seat = _requireSeat(gameId);
        uint256 len = bytes(message).length;
        if (len == 0 || len > MAX_TRANSMISSION_LENGTH) revert InvalidMessage();
        emit Transmission(gameId, seat, message);
    }

    // ═════════════════════════════════════════════════════════════ VIEWS
    // Handles are opaque identifiers; returning them leaks nothing. The ACL decides who can decrypt.

    function getGame(uint256 gameId) external view exists(gameId) returns (Game memory) {
        return _games[gameId];
    }

    function getPlayers(
        uint256 gameId
    ) external view exists(gameId) returns (address[4] memory players, string[4] memory codenames) {
        return (_players[gameId], _names[gameId]);
    }

    function getInvitees(uint256 gameId) external view exists(gameId) returns (address[3] memory) {
        return _invitees[gameId];
    }

    function getOutcomes(uint256 gameId) external view exists(gameId) returns (uint8[3] memory) {
        return _outcomes[gameId];
    }

    /// @notice Seat of `player` in `gameId`, or SEAT_UNKNOWN if not seated.
    function seatOf(uint256 gameId, address player) external view returns (uint8) {
        uint8 s = _seatPlusOne[gameId][player];
        return s == 0 ? SEAT_UNKNOWN : s - 1;
    }

    /// @notice Encrypted role handle for a seat (true = Mole). Only that seat's player may decrypt it.
    function roleHandle(uint256 gameId, uint8 seat) external view returns (ebool) {
        return _isMole[gameId][seat];
    }

    function actionHandle(uint256 gameId, uint8 mission, uint8 seat) external view returns (euint8) {
        return _actions[gameId][mission][seat];
    }

    function intelHandle(uint256 gameId, uint8 mission, uint8 seat) external view returns (ebool) {
        return _intel[gameId][mission][seat];
    }

    function voteHandle(uint256 gameId, uint8 seat) external view returns (euint8) {
        return _votes[gameId][seat];
    }

    /// @notice The ciphertext currently awaiting public decryption (zero when none).
    function pendingRevealHandles(uint256 gameId) external view returns (bytes32[] memory handles) {
        Phase p = _games[gameId].phase;
        if (p == Phase.MissionReveal) {
            handles = new bytes32[](1);
            handles[0] = FHE.toBytes32(_pendingReveal[gameId]);
        } else if (p == Phase.VoteReveal) {
            handles = new bytes32[](2);
            handles[0] = FHE.toBytes32(_pendingReveal[gameId]);
            handles[1] = FHE.toBytes32(_moleSeat[gameId]);
        }
    }

    /// @notice Encrypted Mole seat handle. Only decryptable publicly once the game is over.
    function moleSeatHandle(uint256 gameId) external view returns (euint8) {
        return _moleSeat[gameId];
    }

    // ═════════════════════════════════════════════════════════════ INTERNAL

    function _seat(uint256 gameId, address player, string calldata codename) private {
        Game storage g = _games[gameId];
        uint8 seat = g.playerCount;
        _players[gameId][seat] = player;
        _names[gameId][seat] = codename;
        _seatPlusOne[gameId][player] = seat + 1;
        g.playerCount = seat + 1;
        _touch(gameId);
        emit PlayerJoined(gameId, player, seat, codename);
    }

    function _requireSeat(uint256 gameId) private view returns (uint8) {
        uint8 s = _seatPlusOne[gameId][msg.sender];
        if (s == 0) revert NotPlayer();
        return s - 1;
    }

    function _checkName(string calldata codename) private pure {
        uint256 len = bytes(codename).length;
        if (len == 0 || len > MAX_NAME_LENGTH) revert InvalidName();
    }

    function _touch(uint256 gameId) private {
        _games[gameId].updatedAt = uint64(block.timestamp);
    }
}
