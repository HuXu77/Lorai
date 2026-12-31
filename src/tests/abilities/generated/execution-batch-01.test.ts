import { ZoneType } from '../../../engine/models';
import { TestHarness } from '../../engine-test-utils';

describe('Generated Execution Tests Batch 1', () => {

    describe('Merlin - Goat - Gain Lore', () => {
        it('should gain 1 lore when played', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['Merlin - Goat']);
            test.setInk('Player 1', 10); // sufficient ink
            
            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'Merlin - Goat');
            
            // Verify
            expect(player.lore).toBe(initialLore + 1);
        });
    });

    describe('Hans - Noble Scoundrel - Gain Lore', () => {
        it('should gain 1 lore when played', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['Hans - Noble Scoundrel']);
            test.setPlay('Player 1', ['Ariel - On Human Legs']); // a Princess in play
            test.setInk('Player 1', 10); // sufficient ink
            
            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'Hans - Noble Scoundrel');
            
            // Verify
            expect(player.lore).toBe(initialLore + 1);
        });
    });

    describe('Robin Hood - Archery Contestant - Gain Lore', () => {
        it('should gain 1 lore when played', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['Robin Hood - Archery Contestant']);
            test.setPlay('Player 2', ['Mickey Mouse - Brave Little Tailor']);
            test.getPlayer('Player 2').play[0].damage = 1; // an opponent has a damaged character
            test.setInk('Player 1', 10); // sufficient ink
            
            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'Robin Hood - Archery Contestant');
            
            // Verify
            expect(player.lore).toBe(initialLore + 1);
        });
    });

    describe('The White Rose - Jewel of the Garden - Gain Lore', () => {
        it('should gain 1 lore when played', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['The White Rose - Jewel of the Garden']);
            test.setInk('Player 1', 10); // sufficient ink
            
            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'The White Rose - Jewel of the Garden');
            
            // Verify
            expect(player.lore).toBe(initialLore + 1);
        });
    });

    describe('Alistair Krei - Ambitious Entrepreneur - Gain Lore', () => {
        it('should gain 1 lore when played', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['Alistair Krei - Ambitious Entrepreneur']);
            test.setPlay('Player 2', ['Dinglehopper']); // an opponent has an item
            test.setInk('Player 1', 10); // sufficient ink
            
            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'Alistair Krei - Ambitious Entrepreneur');
            
            // Verify
            expect(player.lore).toBe(initialLore + 1);
        });
    });

    describe('Moana - Kakamora Leader - Gain Lore', () => {
        it('should gain 1 lore for the character that moved', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['Moana - Kakamora Leader']);
            test.setInk('Player 1', 10); // sufficient ink
            
            // The lore is for each character she moves to a location, herself included
            test.setPlay('Player 1', ['Never Land - Mermaid Lagoon']);
            test.turnManager.registerChoiceHandler(player.id, async (choice: any) =>
                ({ requestId: choice.id, playerId: choice.playerId, selectedIds: [choice.options[0].id], timestamp: Date.now() }));

            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'Moana - Kakamora Leader');
            
            // Verify
            expect(player.lore).toBe(initialLore + 1);
        });
    });

    describe('Cinderella - The Right One - Gain Lore', () => {
        it('should gain 3 lore when played', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['Cinderella - The Right One']);
            test.setInk('Player 1', 10); // sufficient ink
            // The lore is for putting The Glass Slipper from the discard on the bottom of the deck
            player.addCardToZone(test.getCard('The Glass Slipper') as any, ZoneType.Discard);
            
            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'Cinderella - The Right One');
            
            // Verify
            expect(player.lore).toBe(initialLore + 3);
        });
    });

    describe('Honeymaren - Northuldra Guide - Gain Lore', () => {
        it('should gain 1 lore when played', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['Honeymaren - Northuldra Guide']);
            test.setPlay('Player 2', ['Mickey Mouse - Brave Little Tailor'], false); // an opponent has an exerted character
            test.setInk('Player 1', 10); // sufficient ink
            
            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'Honeymaren - Northuldra Guide');
            
            // Verify
            expect(player.lore).toBe(initialLore + 1);
        });
    });

    describe('Mirabel Madrigal - Curious Child - Gain Lore', () => {
        it('should gain 1 lore when played', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['Mirabel Madrigal - Curious Child', 'Hakuna Matata']); // a song to reveal
            test.setInk('Player 1', 10); // sufficient ink
            
            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'Mirabel Madrigal - Curious Child');
            
            // Verify
            expect(player.lore).toBe(initialLore + 1);
        });
    });

    describe('Bambi - Little Prince - Gain Lore', () => {
        it('should gain 1 lore when played', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['Bambi - Little Prince']);
            test.setInk('Player 1', 10); // sufficient ink
            
            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'Bambi - Little Prince');
            
            // Verify
            expect(player.lore).toBe(initialLore + 1);
        });
    });

    describe('Bambi - Little Prince - Gain Lore', () => {
        it('should gain 1 lore when played', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['Bambi - Little Prince']);
            test.setInk('Player 1', 10); // sufficient ink
            
            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'Bambi - Little Prince');
            
            // Verify
            expect(player.lore).toBe(initialLore + 1);
        });
    });

    describe('Genie - Towering Phantasm - Gain Lore', () => {
        it('should gain 3 lore when played', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['Genie - Towering Phantasm']);
            // Each opponent needs an exerted character in play
            test.setPlay('Player 2', ['Ariel - On Human Legs']);
            test.getPlayer('Player 2').play[0].ready = false;
            test.setInk('Player 1', 10); // sufficient ink
            
            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'Genie - Towering Phantasm');
            
            // Verify
            expect(player.lore).toBe(initialLore + 3);
        });
    });

    describe('Hans - Noble Scoundrel - Gain Lore', () => {
        it('should gain 1 lore when played', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['Hans - Noble Scoundrel']);
            test.setPlay('Player 1', ['Ariel - On Human Legs']); // a Princess in play
            test.setInk('Player 1', 10); // sufficient ink
            
            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'Hans - Noble Scoundrel');
            
            // Verify
            expect(player.lore).toBe(initialLore + 1);
        });
    });

    describe('Lena Sabrewing - Mysterious Duck - Gain Lore', () => {
        it('should gain 1 lore when played', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['Lena Sabrewing - Mysterious Duck']);
            test.setPlay('Player 1', ['Mickey Mouse - Brave Little Tailor']);
            const host = test.getPlayer('Player 1').play[0];
            host.meta = { ...host.meta, cardsUnder: [{ instanceId: 'under' }] } as any; // a character with a card under them
            test.setInk('Player 1', 10); // sufficient ink
            
            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'Lena Sabrewing - Mysterious Duck');
            
            // Verify
            expect(player.lore).toBe(initialLore + 1);
        });
    });

    describe('Coldstone - Reincarnated Cyborg - Gain Lore', () => {
        it('should gain 2 lore when played', async () => {
            const test = new TestHarness();
            await test.initialize();
            const player = test.getPlayer('Player 1');
            
            // Setup
            test.setHand('Player 1', ['Coldstone - Reincarnated Cyborg']);
            test.setPlay('Player 1', ['Goliath - Clan Leader', 'Goliath - Clan Leader']);
            const p1 = test.getPlayer('Player 1');
            p1.discard = p1.play.splice(0); // two Gargoyle character cards in the discard
            test.setInk('Player 1', 10); // sufficient ink
            
            const initialLore = player.lore;
            
            // Execute
            await test.playCard('Player 1', 'Coldstone - Reincarnated Cyborg');
            
            // Verify
            expect(player.lore).toBe(initialLore + 2);
        });
    });
});
