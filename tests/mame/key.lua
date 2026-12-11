local path = "C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/tests/mame/key.txt"
local out = io.open(path,"w")
local m = manager.machine
local cpu = m.devices[":maincpu"]
local idata = cpu.spaces["idata"]
local ports = m.ioport.ports
local f = ports[":KEYS1"].fields["Bet 1"]
local fr=0
emu.register_frame_done(function()
  fr=fr+1
  if fr>=300 and fr<340 then
    f:set_value(1)
    out:write(string.format("f=%d KEYS1=%02X KEYS2=%02X P1=%02X id27=%02X id2A=%02X id60=%02X\n",
      fr, ports[":KEYS1"]:read(), ports[":KEYS2"]:read(), ports[":P1"]:read(),
      idata:read_u8(0x27), idata:read_u8(0x2A), idata:read_u8(0x60)))
  end
  if fr==340 then f:set_value(0) end
  if fr>360 then out:close(); m:exit() end
end)
